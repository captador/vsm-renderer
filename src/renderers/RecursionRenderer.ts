/**
 * RecursionRenderer
 * Draws the interior of a filled holon (an S1 unit with `children` in
 * `recursive` mode) from its precomputed {@link HolonFill} (see
 * `layout/holon.ts`, the single source of the glyph geometry):
 *
 * - the **op window** — the child's S1 units (and their channel c), drawn by
 *   the regular units renderer inside the op circle. Child holons are filled
 *   again by the same code, so the recursion is `renderUnitsLayer` →
 *   `buildHolon` → `renderUnitsLayer` over the precomputed glyph tree;
 * - the **frame window** — the child metasystem (S5/S4/S3 bars and the spine
 *   connectors between them), drawn by the regular metasystem renderer inside
 *   the rotated management frame, along the holon axis.
 *
 * Each window is a Konva group carrying the window's similarity transform and
 * clipped to its shape (in child coordinates), so nested levels compose by
 * plain group nesting. Window contents are interactive like the top level:
 * the child renderers emit through the holon's own emit, which prepends the
 * holon's {@link HolonPathStep} to the event's `holonPath` and hands it to
 * the emit of the diagram the holon is drawn in — so at the top the path
 * holds every holon from the rendered system down to the clicked element.
 * Click handlers cancel bubbling, so the innermost element wins over the
 * holon unit around it.
 *
 * Level of detail: every filled holon gets a {@link HolonView} with empty
 * windows. With a view collector (the renderer's recursive mode) interiors
 * are built lazily by {@link updateHolonDetail} — only for holons that are
 * large enough in device pixels and near the viewport — hidden when they
 * leave it and freed when they shrink far below the threshold. Without a
 * collector they are built eagerly, down the whole glyph tree.
 */

import Konva from 'konva';
import type { ChannelVisibility, HolonPathStep, VsmEvent } from '../types';
import type { Palette } from '../utils/palette';
import {
  composeSimilarity,
  holonDetail,
  type Similarity,
  type UnitGlyph,
  type HolonFill,
  type Viewport,
} from '../layout';
import { renderChannelLayer } from './ChannelRenderer';
import { renderMetasystemLayer } from './MetasystemRenderer';
import { renderUnitsLayer } from './UnitsRenderer';

export interface HolonWindowOptions {
  channels: ChannelVisibility;
  colors: Palette;
}

/** A filled holon on the canvas: its glyph, its windows and (once built) its child holons. */
export interface HolonView {
  /** The holon's glyph (with `fill`), in the coordinates of its diagram. */
  glyph: UnitGlyph;
  /** Maps the holon's diagram coordinates to top-level (stage content) coordinates. */
  world: Similarity;
  /** The holon unit and its index in the `s1` of the system it is drawn in. */
  step: HolonPathStep;
  /**
   * Emit of the diagram the holon is drawn in (it already prefixes the path
   * of that diagram); events from the holon's interior go through it.
   */
  emit: (e: VsmEvent) => void;
  /** Op-circle window (child S1 units), empty until built. */
  ops: Konva.Group;
  /** Frame window (child metasystem), empty until built. */
  meta: Konva.Group;
  built: boolean;
  shown: boolean;
  /** Views of the filled holons inside the op window (lazy mode, once built). */
  children: HolonView[];
}

/** Where renderUnitsLayer registers filled holons for lazy, viewport-driven building. */
export interface HolonCollector {
  views: HolonView[];
  /** Maps the rendered diagram's coordinates to top-level coordinates. */
  world: Similarity;
}

/** Konva group attributes of a similarity transform. */
export function groupTransform(t: Similarity) {
  return {
    x: t.x,
    y: t.y,
    rotation: t.rotation,
    scaleX: t.scale,
    scaleY: t.scale,
    offsetX: t.offsetX,
    offsetY: t.offsetY,
  };
}

/**
 * The layer renderers add() their nodes while rendering and call
 * batchDraw()/getStage() from hover handlers, so a tiny shim redirects their
 * output into a window group and the hover calls to the group's real layer
 * and stage.
 */
function asLayer(group: Konva.Group): Konva.Layer {
  return {
    add: (node: Konva.Group | Konva.Shape) => {
      group.add(node);
    },
    batchDraw: () => {
      group.getLayer?.()?.batchDraw();
    },
    getStage: () => group.getStage?.() ?? null,
  } as unknown as Konva.Layer;
}

/**
 * The event as seen one level up: `step` (the holon the element was drawn
 * in) is prepended to its `holonPath`.
 */
export function withHolonStep(e: VsmEvent, step: HolonPathStep): VsmEvent {
  const inner = 'holonPath' in e && e.holonPath ? e.holonPath : [];
  return { ...e, holonPath: [step, ...inner] } as VsmEvent;
}

/** Only channel c (operational dependencies) lives entirely inside the op circle. */
function opsWindowChannels(channels: ChannelVisibility): ChannelVisibility {
  return { a: false, b: false, c: channels.c, d: false, e: false, f: false, g: false };
}

/** Empty op-circle window: the ops transform, clipped to the op circle. */
export function createOpsWindow(parent: Konva.Container, fill: HolonFill): Konva.Group {
  const clip = fill.opsClip;
  const win = new Konva.Group({
    ...groupTransform(fill.ops),
    name: 'holon-ops',
    clipFunc: (ctx: Konva.Context) => {
      ctx.arc(clip.x, clip.y, clip.r, 0, Math.PI * 2);
    },
  });
  parent.add(win);
  return win;
}

/** Empty frame window: the meta transform, clipped to the S5/S4/S3 bars. */
export function createMetaWindow(parent: Konva.Container, fill: HolonFill): Konva.Group {
  const win = new Konva.Group({
    ...groupTransform(fill.meta),
    name: 'holon-meta',
    clipX: fill.metaClip.x,
    clipY: fill.metaClip.y,
    clipWidth: fill.metaClip.width,
    clipHeight: fill.metaClip.height,
  });
  parent.add(win);
  return win;
}

/**
 * Draw a holon's interior into its windows: the child S1 units (+ channel c)
 * in the op window, the child metasystem in the frame window. With `lazy`,
 * the child's own filled holons get empty windows and are registered in
 * `view.children`; otherwise they are built right away, recursively.
 */
export function buildHolon(view: HolonView, options: HolonWindowOptions, lazy: boolean): void {
  const fill = view.glyph.fill!;
  const ops = asLayer(view.ops);
  // Events of the interior reach the host with this holon in their path
  const emit = (e: VsmEvent) => view.emit(withHolonStep(e, view.step));
  renderChannelLayer(
    ops,
    fill.child,
    opsWindowChannels(options.channels),
    options.colors,
    fill.units
  );
  renderUnitsLayer(
    ops,
    fill.child,
    emit,
    options.colors,
    { channels: options.channels },
    fill.units,
    lazy ? { views: view.children, world: composeSimilarity(view.world, fill.ops) } : undefined
  );
  renderMetasystemLayer(asLayer(view.meta), fill.child, emit, options.colors);
  view.built = true;
}

/** Free a holon's interior (its windows stay, empty). */
function clearHolon(view: HolonView): void {
  view.ops.destroyChildren();
  view.meta.destroyChildren();
  view.children = [];
  view.built = false;
}

function setShown(view: HolonView, shown: boolean): boolean {
  if (view.shown === shown) return false;
  view.ops.visible(shown);
  view.meta.visible(shown);
  view.shown = shown;
  return true;
}

/**
 * Bring holon interiors in line with the viewport: build and show the ones
 * that are large enough and near the screen, hide the others, free the ones
 * far too small to matter. Walks only into shown holons, so the cost follows
 * what is visible, not the size of the tree.
 *
 * @returns `true` when anything changed (a redraw is needed).
 */
export function updateHolonDetail(
  views: HolonView[],
  viewport: Viewport,
  options: HolonWindowOptions,
  minPx?: number
): boolean {
  let changed = false;
  for (const view of views) {
    const detail = holonDetail(view.glyph, view.world, viewport, minPx);
    if (detail === 'show') {
      if (!view.built) {
        buildHolon(view, options, true);
        changed = true;
      }
      changed = setShown(view, true) || changed;
      changed = updateHolonDetail(view.children, viewport, options, minPx) || changed;
    } else {
      changed = setShown(view, false) || changed;
      if (detail === 'drop' && view.built) {
        clearHolon(view);
        changed = true;
      }
    }
  }
  return changed;
}
