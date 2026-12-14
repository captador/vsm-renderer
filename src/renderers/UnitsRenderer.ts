/**
 * UnitsRenderer
 * Renders S1 operational units: circles, management squares, labels, and connectors
 */

import Konva from 'konva';
import { VsmSystem, VsmEvent, S1Unit, ChannelVisibility } from '../types';
import { COLORS, lightenHex, type Palette } from '../utils/palette';
import {
  SQ_CX,
  SQ_W,
  SQ_H,
  IDENTITY,
  layoutUnits,
  boxBounds,
  type Pt,
  type UnitGlyph,
} from '../layout';
import {
  createOpsWindow,
  createMetaWindow,
  buildHolon,
  type HolonCollector,
  type HolonView,
} from './RecursionRenderer';

const ALL_CHANNELS: ChannelVisibility = {
  a: true,
  b: true,
  c: true,
  d: true,
  e: true,
  f: true,
  g: false,
};

type KonvaEvt = { cancelBubble?: boolean } | undefined;

/**
 * Stop the event at the element that handles it: a unit inside a filled
 * holon's window must not also fire the click of the holon unit around it.
 */
function stopBubble(e: KonvaEvt): void {
  if (e) e.cancelBubble = true;
}

function createUnitClickHandler(
  emit: (e: VsmEvent) => void,
  index: number,
  unit: S1Unit
): (e?: KonvaEvt) => void {
  return (e) => {
    stopBubble(e);
    emit({ type: 'click:s1', index, unit });
  };
}

/**
 * Render all S1 units
 *
 * Unit geometry comes from `glyphs` (default: `layoutUnits(system, depth)`,
 * see `layout/holon.ts`). When `recursion` is given with `depth >= 1`, every
 * holon (unit with `children`) is drawn as a filled holon glyph: an op circle
 * holding the child's S1 units and a rotated management frame holding the
 * child metasystem, with the S3* / S2 markers in the gap between them —
 * recursively, down `depth` levels.
 *
 * With a `holons` collector the interiors are left empty and every filled
 * holon is registered there for viewport-driven building (level of detail,
 * see `updateHolonDetail`); without one they are built right away.
 *
 * The S3* ▽ / S2 △ markers of a filled holon stand for the child system's
 * S3* and S2 (its own triangles are clipped out of the frame window), so
 * they emit `click:s3star` / `click:s2` with the child's ids and a
 * `holonPath` that ends at the holon.
 */
export function renderUnitsLayer(
  layer: Konva.Layer,
  system: VsmSystem,
  emit: (e: VsmEvent) => void,
  colors: Palette = COLORS,
  recursion?: { depth?: number; channels: ChannelVisibility },
  glyphs: UnitGlyph[] = layoutUnits(system, recursion?.depth ?? 0),
  holons?: HolonCollector
): void {
  const n = system.s1.length;
  const windowOptions = { channels: recursion?.channels ?? ALL_CHANNELS, colors };

  // Shared tooltip — shown on mgmt-box hover, added last so it renders above all units
  const tooltip = new Konva.Label({ listening: false, visible: false, opacity: 0.92 });
  tooltip.add(new Konva.Tag({ fill: '#2a2a2a', cornerRadius: 3 }));
  tooltip.add(
    new Konva.Text({
      fontFamily: '-apple-system, system-ui, sans-serif',
      fontSize: 11,
      padding: 5,
      fill: 'white',
      listening: false,
    })
  );

  for (let i = 0; i < n; i++) {
    const unit = system.s1[i];
    const g = glyphs[i];
    const label = `1${String.fromCharCode(97 + i)}`; // 1a, 1b, 1c...
    const displayName = unit.name || label;

    const unitGroup = new Konva.Group({ name: `unit-${i}`, x: 0, y: 0 });

    const isHolon = Boolean(unit.children);
    // Filled holon (recursive mode): the child system replaces the name label
    // and the [+] marker; circle and frame share the rotated holon axis.
    const fill = g.fill;
    const borderSW = 2;
    const lineSW = 1.5;

    // strokeScaleEnabled:false keeps outlines at constant screen width under
    // zoom, so deeply nested S1 details stay crisp when zoomed in far
    const crisp = { strokeScaleEnabled: false } as const;

    // Connector between op circle and mgmt box, drawn under both: to the
    // square's lower-left corner for a plain unit, along the holon axis to
    // the frame centre for a filled holon.
    const mgmtBounds = boxBounds(g.mgmt);
    unitGroup.add(
      new Konva.Line({
        points: fill
          ? [g.op.x, g.op.y, g.mgmt.x, g.mgmt.y]
          : [g.op.x, g.op.y, mgmtBounds.x0, mgmtBounds.y1],
        stroke: colors.stroke,
        strokeWidth: lineSW,
        listening: false,
        ...crisp,
      })
    );

    // S1 operation circle — drawn before the op window so the child's S1s
    // show inside it
    const opCircle = new Konva.Circle({
      x: g.op.x,
      y: g.op.y,
      radius: g.op.r,
      fill: colors.white,
      stroke: colors.stroke,
      strokeWidth: borderSW,
      name: `s1-op-${i}`,
      ...crisp,
    });
    unitGroup.add(opCircle);
    const opsWindow = fill ? createOpsWindow(unitGroup, fill) : undefined;

    // S1 management box — the upright square diagonally above the op circle,
    // or the rotated frame on the holon axis for a filled holon
    const mgmtBox = new Konva.Rect({
      x: g.mgmt.x,
      y: g.mgmt.y,
      width: g.mgmt.w,
      height: g.mgmt.h,
      offsetX: g.mgmt.w / 2,
      offsetY: g.mgmt.h / 2,
      rotation: g.mgmt.rotation,
      cornerRadius: fill ? 6 : 7,
      fill: colors.white,
      stroke: colors.stroke,
      strokeWidth: borderSW,
      name: `s1-mgmt-${i}`,
      ...crisp,
    });
    unitGroup.add(mgmtBox);

    if (fill) {
      // S3* ▽ and S2 △ markers in the gap between circle and frame — they
      // are the child system's S3* and S2, so clicks address those
      const step = { index: i, unit };
      const marker = (pts: Pt[], color: string, stroke: string, key: 's3star' | 's2') => {
        const shape = new Konva.Line({
          points: pts.flatMap((p) => [p.x, p.y]),
          closed: true,
          fill: color,
          stroke,
          strokeWidth: 1,
          name: `holon-${key}-${i}`,
          ...crisp,
        });
        const id = fill.child.metasystem[key].id;
        shape.on('click tap', (e: KonvaEvt) => {
          stopBubble(e);
          emit({ type: `click:${key}`, id, holonPath: [step] } as VsmEvent);
        });
        shape.on('dblclick dbltap', (e: KonvaEvt) => {
          stopBubble(e);
          emit({ type: `dblclick:${key}`, id, holonPath: [step] } as VsmEvent);
        });
        shape.on('mouseenter', () => {
          shape.fill(lightenHex(color, 40));
          layer.batchDraw();
        });
        shape.on('mouseleave', () => {
          shape.fill(color);
          layer.batchDraw();
        });
        return shape;
      };
      if (g.s3star) unitGroup.add(marker(g.s3star, colors.s3, '#c23a22', 's3star'));
      if (g.s2) unitGroup.add(marker(g.s2, colors.s2, '#d9a52f', 's2'));

      const view: HolonView = {
        glyph: g,
        world: holons?.world ?? IDENTITY,
        step,
        emit,
        ops: opsWindow!,
        meta: createMetaWindow(unitGroup, fill),
        built: false,
        shown: true,
        children: [],
      };
      if (holons) holons.views.push(view);
      else buildHolon(view, windowOptions, false);
    }

    if (!fill) {
      const my = g.mgmt.y;

      // BPMN-style [+] marker for holons: a small square with a plus inside,
      // horizontally centred, vertically at the bottom edge of the mgmt square
      if (isHolon) {
        const plusCx = SQ_CX;
        const boxR = 8;
        const plusCy = my + SQ_H / 2 - boxR - 2;
        const plusR = 5;
        const plusProps = {
          stroke: colors.label,
          strokeWidth: 1.6,
          listening: false,
          strokeScaleEnabled: false,
        } as const;
        unitGroup.add(
          new Konva.Rect({
            x: plusCx - boxR,
            y: plusCy - boxR,
            width: boxR * 2,
            height: boxR * 2,
            stroke: colors.label,
            strokeWidth: 1.6,
            listening: false,
            strokeScaleEnabled: false,
          })
        );
        unitGroup.add(
          new Konva.Line({
            points: [plusCx - plusR, plusCy, plusCx + plusR, plusCy],
            ...plusProps,
          })
        );
        unitGroup.add(
          new Konva.Line({
            points: [plusCx, plusCy - plusR, plusCx, plusCy + plusR],
            ...plusProps,
          })
        );
      }

      // Label: centered in the box, word-wrapped, truncated with ellipsis if too long
      // (height reduced to leave room for the [+] marker at the bottom)
      unitGroup.add(
        new Konva.Text({
          x: SQ_CX - SQ_W / 2 + 4,
          y: my - SQ_H / 2,
          width: SQ_W - 8,
          height: SQ_H - 12,
          text: displayName,
          fontSize: 10,
          fontFamily: '-apple-system, system-ui, sans-serif',
          fontStyle: 'bold',
          fill: colors.label,
          align: 'center',
          verticalAlign: 'middle',
          wrap: 'word',
          ellipsis: true,
          listening: false,
        })
      );
    }

    unitGroup.on('click tap', createUnitClickHandler(emit, i, unit));

    unitGroup.on('dblclick dbltap', (e: KonvaEvt) => {
      stopBubble(e);
      emit({ type: 'dblclick:s1', index: i, unit });
      if (unit.children) {
        emit({ type: 'drillDown', index: i, unit, path: [] });
      }
    });

    unitGroup.on('mouseenter', () => {
      opCircle.fill(colors.hover);
      mgmtBox.fill(colors.hover);
      tooltip.getText().text(displayName);
      tooltip.position({ x: mgmtBounds.x1 + 6, y: mgmtBounds.y0 });
      tooltip.visible(true);
      layer.batchDraw();
      const stage = layer.getStage();
      if (stage?.container()?.style) stage.container()!.style.cursor = 'pointer';
    });
    unitGroup.on('mouseleave', () => {
      opCircle.fill(colors.white);
      mgmtBox.fill(colors.white);
      tooltip.visible(false);
      layer.batchDraw();
      const stage = layer.getStage();
      if (stage?.container()?.style) stage.container()!.style.cursor = 'grab';
    });

    layer.add(unitGroup);
  }

  // Add tooltip last — renders above all unit groups within the layer
  layer.add(tooltip);
}
