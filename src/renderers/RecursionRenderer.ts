/**
 * RecursionRenderer
 * Draws the interior of a filled holon (an S1 unit with `children` in
 * `recursive` mode) from its precomputed {@link HolonFill} (see
 * `layout/holon.ts`, the single source of the glyph geometry):
 *
 * - the **op window** — the child's S1 units (and their channel c), drawn by
 *   the regular units renderer inside the op circle. Child holons are filled
 *   again by the same code, so the recursion is `renderUnitsLayer` →
 *   `renderOpsWindow` → `renderUnitsLayer` over the precomputed glyph tree;
 * - the **frame window** — the child metasystem (S5/S4/S3 bars and the spine
 *   connectors between them), drawn by the regular metasystem renderer inside
 *   the rotated management frame, along the holon axis.
 *
 * Each window is a Konva group carrying the window's similarity transform and
 * clipped to its shape (in child coordinates), so nested levels compose by
 * plain group nesting. Window contents are decorative: the window group is
 * non-listening (Konva inherits that to the whole subtree) and their emit is
 * a no-op, so clicks keep operating on the top-level units.
 */

import Konva from 'konva';
import type { ChannelVisibility } from '../types';
import type { Palette } from '../utils/palette';
import type { HolonFill, Similarity } from '../layout';
import { renderChannelLayer } from './ChannelRenderer';
import { renderMetasystemLayer } from './MetasystemRenderer';
import { renderUnitsLayer } from './UnitsRenderer';

export interface HolonWindowOptions {
  channels: ChannelVisibility;
  colors: Palette;
}

/** Konva group attributes of a similarity transform. */
function groupTransform(t: Similarity) {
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
 * The layer renderers only call add() while rendering (batchDraw/getStage are
 * used in hover handlers, which never fire on non-listening windows), so a
 * tiny shim redirects their output into a window group.
 */
function asLayer(group: Konva.Group): Konva.Layer {
  return {
    add: (node: Konva.Group | Konva.Shape) => {
      group.add(node);
    },
  } as unknown as Konva.Layer;
}

const noop = () => {};

/** Only channel c (operational dependencies) lives entirely inside the op circle. */
function opsWindowChannels(channels: ChannelVisibility): ChannelVisibility {
  return { a: false, b: false, c: channels.c, d: false, e: false, f: false, g: false };
}

/** Child S1 units inside the op circle (recurses into child holons). */
export function renderOpsWindow(
  parent: Konva.Container,
  fill: HolonFill,
  options: HolonWindowOptions
): void {
  const clip = fill.opsClip;
  const win = new Konva.Group({
    ...groupTransform(fill.ops),
    listening: false,
    name: 'holon-ops',
    clipFunc: (ctx: Konva.Context) => {
      ctx.arc(clip.x, clip.y, clip.r, 0, Math.PI * 2);
    },
  });
  parent.add(win);
  const layer = asLayer(win);
  renderChannelLayer(
    layer,
    fill.child,
    opsWindowChannels(options.channels),
    options.colors,
    fill.units
  );
  renderUnitsLayer(
    layer,
    fill.child,
    noop,
    options.colors,
    { channels: options.channels },
    fill.units
  );
}

/** Child S5/S4/S3 inside the rotated management frame. */
export function renderMetaWindow(
  parent: Konva.Container,
  fill: HolonFill,
  options: HolonWindowOptions
): void {
  const win = new Konva.Group({
    ...groupTransform(fill.meta),
    listening: false,
    name: 'holon-meta',
    clipX: fill.metaClip.x,
    clipY: fill.metaClip.y,
    clipWidth: fill.metaClip.width,
    clipHeight: fill.metaClip.height,
  });
  parent.add(win);
  renderMetasystemLayer(asLayer(win), fill.child, noop, options.colors);
}
