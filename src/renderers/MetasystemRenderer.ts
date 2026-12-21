/**
 * MetasystemRenderer
 * Renders S5/S4/S3 bars, S3* ▽ and S2 △ triangles, spine connectors,
 * S3→S3* and S3→S2 elbows, and S4↔futureEnv arcs.
 *
 * Metasystem names are drawn inside the bars (next to the number) and as
 * captions to the right of the triangles, where there is free canvas; name
 * and description also mark each element for the hover tooltip.
 */

import Konva from 'konva';
import type { MetasystemNode, VsmEvent, VsmSystem } from '../types';
import { COLORS, lightenHex, type Palette } from '../utils/palette';
import { arrowHeadPoints } from '../utils/geometry';
import { S5, S4, S3, S3STAR, S2, CMD_L, CMD_R, ENV_X, CANVAS_WIDTH } from '../layout';
import { META_TITLES, describedTooltip, tooltipAttrs } from './tooltip';

const FONT = '-apple-system, system-ui, sans-serif';

/** Width of the number column at the left of a named bar. */
const BAR_NUM_W = 30;

/** Half the base width of the S3* ▽ and S2 △ triangles. */
const TRI_HALF_W = 30;

/** Gap between a triangle's widest point and its caption. */
const CAPTION_GAP = 4;

/**
 * Caption boxes right of the triangles, as tall as the triangle and
 * vertically centred on it: S3* between the triangle and the S3 bar, S2
 * between the triangle and the right canvas edge — both clear of the S3
 * elbows above, the channel b / f verticals below and channel g at x 285.
 */
export const S3STAR_CAPTION = {
  x: S3STAR.cx + TRI_HALF_W + CAPTION_GAP,
  y: S3STAR.topY,
  width: S3.x - 6 - (S3STAR.cx + TRI_HALF_W + CAPTION_GAP),
  height: S3STAR.botY - S3STAR.topY,
};
export const S2_CAPTION = {
  x: S2.cx + TRI_HALF_W + CAPTION_GAP,
  y: S2.topY,
  width: CANVAS_WIDTH - 6 - (S2.cx + TRI_HALF_W + CAPTION_GAP),
  height: S2.botY - S2.topY,
};

type MetaKey = 's2' | 's3' | 's3star' | 's4' | 's5';

type KonvaEvt = { cancelBubble?: boolean } | undefined;

/**
 * Handle the event here only: inside a filled holon's frame window the bars
 * sit in the holon unit's group, whose own click must not fire as well.
 */
function stopBubble(e: KonvaEvt): void {
  if (e) e.cancelBubble = true;
}

function bar(
  label: string,
  color: string,
  rect: { x: number; y: number; width: number; height: number },
  emit: (e: VsmEvent) => void,
  key: MetaKey,
  node: MetasystemNode,
  layer: Konva.Layer,
  colors: Palette
): Konva.Group {
  const id = node.id;
  const name = node.name?.trim();
  const g = new Konva.Group({
    name: `meta-${key}`,
    ...tooltipAttrs(describedTooltip(node, META_TITLES[key])),
  });
  const hoverFill = lightenHex(color, 40);

  const rectShape = new Konva.Rect({
    x: rect.x,
    y: rect.y,
    width: rect.width,
    height: rect.height,
    cornerRadius: 7,
    fill: color,
  });
  g.add(rectShape);

  // The number, centred — or, when the bar is named, in a column at the left
  g.add(
    new Konva.Text({
      x: rect.x,
      y: rect.y,
      width: name ? BAR_NUM_W : rect.width,
      height: rect.height,
      text: label,
      fontSize: 17,
      fontFamily: FONT,
      fontStyle: 'bold',
      fill: colors.white,
      align: 'center',
      verticalAlign: 'middle',
      listening: false,
    })
  );

  // The name, right of the number: dark text, readable on all bar colors
  // (white is too faint on the light blue / green bars at this size)
  if (name) {
    g.add(
      new Konva.Text({
        x: rect.x + BAR_NUM_W,
        y: rect.y + 2,
        width: rect.width - BAR_NUM_W - 8,
        height: rect.height - 4,
        text: name,
        fontSize: 11,
        fontFamily: FONT,
        fontStyle: 'bold',
        fill: colors.label,
        align: 'left',
        verticalAlign: 'middle',
        wrap: 'word',
        ellipsis: true,
        listening: false,
        name: `meta-${key}-name`,
      })
    );
  }

  g.on('mouseenter', () => {
    rectShape.fill(hoverFill);
    layer.batchDraw();
    const stage = layer.getStage();
    if (stage?.container()?.style) stage.container()!.style.cursor = 'pointer';
  });
  g.on('mouseleave', () => {
    rectShape.fill(color);
    layer.batchDraw();
    const stage = layer.getStage();
    if (stage?.container()?.style) stage.container()!.style.cursor = 'grab';
  });

  g.on('click tap', (e: KonvaEvt) => {
    stopBubble(e);
    emit({ type: `click:${key}`, id } as VsmEvent);
  });
  g.on('dblclick dbltap', (e: KonvaEvt) => {
    stopBubble(e);
    emit({ type: `dblclick:${key}`, id } as VsmEvent);
  });

  return g;
}

export function renderMetasystemLayer(
  layer: Konva.Layer,
  system: VsmSystem,
  emit: (e: VsmEvent) => void,
  colors: Palette = COLORS
): void {
  // ── Spine connectors ─────────────────────────────────────────────────────

  // S5 ↔ S4 (blue)
  layer.add(
    new Konva.Line({
      points: [CMD_L, S5.y + S5.height, CMD_L, S4.y],
      stroke: colors.s5,
      strokeWidth: 3.4,
    })
  );
  layer.add(
    new Konva.Line({
      points: [CMD_R, S5.y + S5.height, CMD_R, S4.y],
      stroke: colors.s5,
      strokeWidth: 3.4,
    })
  );

  // S4 ↔ S3 (green)
  layer.add(
    new Konva.Line({
      points: [CMD_L, S4.y + S4.height, CMD_L, S3.y],
      stroke: colors.s4,
      strokeWidth: 4.5,
    })
  );
  layer.add(
    new Konva.Line({
      points: [CMD_R, S4.y + S4.height, CMD_R, S3.y],
      stroke: colors.s4,
      strokeWidth: 4.5,
    })
  );

  // S3 → S3* elbow (red, tip plugs into S3 left side)
  layer.add(
    new Konva.Path({
      data: `M 520 216 L ${S3STAR.cx} 216 L ${S3STAR.cx} ${S3STAR.topY}`,
      fill: null as unknown as string,
      stroke: colors.s3,
      strokeWidth: 5,
      lineJoin: 'round',
      lineCap: 'round',
    })
  );

  // S3 → S2 elbow (amber, tip plugs into S3 right side)
  layer.add(
    new Konva.Path({
      data: `M 616 216 L ${S2.cx} 216 L ${S2.cx} ${S2.topY}`,
      fill: null as unknown as string,
      stroke: colors.s2,
      strokeWidth: 5,
      lineJoin: 'round',
      lineCap: 'round',
    })
  );

  // ── Metasystem bars ──────────────────────────────────────────────────────

  const meta = system.metasystem;
  layer.add(bar('5', colors.s5, S5, emit, 's5', meta.s5, layer, colors));
  layer.add(bar('4', colors.s4, S4, emit, 's4', meta.s4, layer, colors));
  layer.add(bar('3', colors.s3, S3, emit, 's3', meta.s3, layer, colors));

  // ── S3* inverted triangle ▽ (LEFT) ──────────────────────────────────────

  const s3starG = new Konva.Group({
    name: 'meta-s3star',
    ...tooltipAttrs(describedTooltip(meta.s3star, META_TITLES.s3star)),
  });
  const s3starPoly = new Konva.Line({
    points: [S3STAR.cx - 30, S3STAR.topY, S3STAR.cx + 30, S3STAR.topY, S3STAR.cx, S3STAR.botY],
    closed: true,
    fill: colors.s3,
    stroke: '#c23a22',
    strokeWidth: 1,
  });
  s3starG.add(s3starPoly);
  s3starG.add(
    new Konva.Text({
      x: S3STAR.cx - 30,
      y: S3STAR.topY,
      width: 60,
      height: S3STAR.botY - S3STAR.topY,
      text: '3*',
      fontSize: 14,
      fontFamily: FONT,
      fontStyle: 'bold',
      fill: colors.white,
      align: 'center',
      verticalAlign: 'middle',
      listening: false,
    })
  );

  s3starG.on('mouseenter', () => {
    s3starPoly.fill(lightenHex(colors.s3, 40));
    layer.batchDraw();
    const stage = layer.getStage();
    if (stage?.container()?.style) stage.container()!.style.cursor = 'pointer';
  });
  s3starG.on('mouseleave', () => {
    s3starPoly.fill(colors.s3);
    layer.batchDraw();
    const stage = layer.getStage();
    if (stage?.container()?.style) stage.container()!.style.cursor = 'grab';
  });
  s3starG.on('click tap', (e: KonvaEvt) => {
    stopBubble(e);
    emit({ type: 'click:s3star', id: system.metasystem.s3star.id });
  });
  s3starG.on('dblclick dbltap', (e: KonvaEvt) => {
    stopBubble(e);
    emit({ type: 'dblclick:s3star', id: system.metasystem.s3star.id });
  });
  layer.add(s3starG);
  addCaption(layer, meta.s3star.name, S3STAR_CAPTION, 's3star', colors);

  // ── S2 upward triangle △ (RIGHT) ─────────────────────────────────────────

  const s2G = new Konva.Group({
    name: 'meta-s2',
    ...tooltipAttrs(describedTooltip(meta.s2, META_TITLES.s2)),
  });
  const s2Poly = new Konva.Line({
    points: [S2.cx - 30, S2.botY, S2.cx + 30, S2.botY, S2.cx, S2.topY],
    closed: true,
    fill: colors.s2,
    stroke: '#d9a52f',
    strokeWidth: 1,
  });
  s2G.add(s2Poly);
  s2G.add(
    new Konva.Text({
      x: S2.cx - 30,
      y: S2.topY,
      width: 60,
      height: S2.botY - S2.topY,
      text: '2',
      fontSize: 14,
      fontFamily: FONT,
      fontStyle: 'bold',
      fill: colors.white,
      align: 'center',
      verticalAlign: 'middle',
      listening: false,
    })
  );

  s2G.on('mouseenter', () => {
    s2Poly.fill(lightenHex(colors.s2, 40));
    layer.batchDraw();
    const stage = layer.getStage();
    if (stage?.container()?.style) stage.container()!.style.cursor = 'pointer';
  });
  s2G.on('mouseleave', () => {
    s2Poly.fill(colors.s2);
    layer.batchDraw();
    const stage = layer.getStage();
    if (stage?.container()?.style) stage.container()!.style.cursor = 'grab';
  });
  s2G.on('click tap', (e: KonvaEvt) => {
    stopBubble(e);
    emit({ type: 'click:s2', id: system.metasystem.s2.id });
  });
  s2G.on('dblclick dbltap', (e: KonvaEvt) => {
    stopBubble(e);
    emit({ type: 'dblclick:s2', id: system.metasystem.s2.id });
  });
  layer.add(s2G);
  addCaption(layer, meta.s2.name, S2_CAPTION, 's2', colors);

  // ── S4 ↔ future env arcs (thin green, two-way, arrowhead per arc) ────────

  layer.add(
    new Konva.Path({
      data: `M 499 126 C 451 107 ${ENV_X + 96} 107 ${ENV_X + 48} 126`,
      fill: null as unknown as string,
      stroke: colors.s4,
      strokeWidth: 2.3,
    })
  );
  // Upper arc: S4 → future env; head at the env end, along the end tangent
  layer.add(
    new Konva.Line({
      points: arrowHeadPoints(ENV_X + 48, 126, Math.atan2(126 - 107, -48), 6.5, 1.5),
      closed: true,
      fill: colors.s4,
    })
  );
  layer.add(
    new Konva.Path({
      data: `M ${ENV_X + 48} 136 C ${ENV_X + 96} 155 451 155 499 136`,
      fill: null as unknown as string,
      stroke: colors.s4,
      strokeWidth: 2.3,
    })
  );
  // Lower arc: future env → S4; head at the S4 end, along the end tangent
  layer.add(
    new Konva.Line({
      points: arrowHeadPoints(499, 136, Math.atan2(136 - 155, 499 - 451), 6.5, 1.5),
      closed: true,
      fill: colors.s4,
    })
  );
}

/**
 * Name caption beside a triangle: there is no room inside the ▽ / △, so the
 * name goes to its right, word-wrapped within the caption box and truncated
 * with "…" (the tooltip has the full text). Not interactive.
 */
function addCaption(
  layer: Konva.Layer,
  name: string | undefined,
  box: { x: number; y: number; width: number; height: number },
  key: 's3star' | 's2',
  colors: Palette
): void {
  const text = name?.trim();
  if (!text) return;
  layer.add(
    new Konva.Text({
      ...box,
      text,
      fontSize: 11,
      fontFamily: FONT,
      fontStyle: 'bold',
      fill: colors.caption,
      align: 'left',
      verticalAlign: 'middle',
      wrap: 'word',
      ellipsis: true,
      listening: false,
      name: `meta-${key}-caption`,
    })
  );
}
