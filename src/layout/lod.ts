/**
 * VSM Renderer — Level of detail for filled holons (pure, no Konva)
 *
 * A filled holon's interior (child S1 units + child metasystem) is only worth
 * drawing when it is large enough on the physical screen and near the
 * viewport. Size is measured in **device pixels** (CSS size × pixel ratio),
 * so a high-resolution screen resolves — and shows — deeper levels at the
 * same zoom than a low-resolution one.
 */

import { HOLON_LOD_MIN_PX } from './constants';
import { applySimilarity, boxCorners, type Pt, type Similarity, type UnitGlyph } from './holon';

/** The visible part of the diagram: stage transform, size and pixel density. */
export interface Viewport {
  /** Stage scale (zoom). */
  zoom: number;
  /** Stage position (pan), CSS px. */
  x: number;
  y: number;
  /** Stage size, CSS px. */
  width: number;
  height: number;
  /** Device pixels per CSS pixel of the canvas (e.g. 1, 2, 3). */
  pixelRatio: number;
}

/**
 * - `show`: build (if needed) and draw the interior;
 * - `hide`: keep what is built but don't draw it (off-screen, or a bit too small);
 * - `drop`: far too small — free the interior's nodes.
 */
export type HolonDetail = 'show' | 'hide' | 'drop';

/**
 * Extra margin around the viewport (fraction of its size) within which
 * interiors are still built, so panning doesn't reveal empty holons.
 */
const VIEWPORT_MARGIN = 0.25;

/** Map a diagram point (in the coordinates of `world`'s level) to screen CSS px. */
function toScreen(world: Similarity, vp: Viewport, p: Pt): Pt {
  const q = applySimilarity(world, p);
  return { x: vp.x + q.x * vp.zoom, y: vp.y + q.y * vp.zoom };
}

/** On-screen radius of the holon's op circle in device pixels. */
export function holonRadiusPx(g: UnitGlyph, world: Similarity, vp: Viewport): number {
  return g.op.r * world.scale * vp.zoom * vp.pixelRatio;
}

/** Whether any part of the holon glyph (circle, frame, markers) is near the viewport. */
export function holonOnScreen(g: UnitGlyph, world: Similarity, vp: Viewport): boolean {
  const c = toScreen(world, vp, g.op);
  const r = g.op.r * world.scale * vp.zoom;
  const pts = [
    { x: c.x - r, y: c.y - r },
    { x: c.x + r, y: c.y + r },
    ...boxCorners(g.mgmt).map((p) => toScreen(world, vp, p)),
  ];
  const x0 = Math.min(...pts.map((p) => p.x));
  const x1 = Math.max(...pts.map((p) => p.x));
  const y0 = Math.min(...pts.map((p) => p.y));
  const y1 = Math.max(...pts.map((p) => p.y));
  const mx = vp.width * VIEWPORT_MARGIN;
  const my = vp.height * VIEWPORT_MARGIN;
  return x1 >= -mx && x0 <= vp.width + mx && y1 >= -my && y0 <= vp.height + my;
}

/**
 * Detail decision for a filled holon glyph `g` whose diagram maps to stage
 * coordinates by `world`. Interiors show from `minPx` device pixels of op
 * circle radius and are dropped below half of that (hysteresis, so zooming
 * around the threshold doesn't rebuild them on every step).
 */
export function holonDetail(
  g: UnitGlyph,
  world: Similarity,
  vp: Viewport,
  minPx: number = HOLON_LOD_MIN_PX
): HolonDetail {
  const r = holonRadiusPx(g, world, vp);
  if (r < minPx / 2) return 'drop';
  if (r < minPx || !holonOnScreen(g, world, vp)) return 'hide';
  return 'show';
}
