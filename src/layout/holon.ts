/**
 * VSM Renderer — S1 unit glyph layout (pure, no Konva)
 *
 * Every S1 unit is drawn as a *glyph*: an op circle plus a management box.
 * `layoutUnits(system, depth)` computes the glyphs of a whole system tree in
 * one pure recursive pass; the renderers, the channel attachment points, the
 * eye-loops and the selection highlight all read their geometry from it, so
 * what is drawn, what is connected and what is highlighted can never drift
 * apart.
 *
 * - A *plain* glyph is the one-level S1 shape: circle (CIRCLE_X, y, CIRCLE_R)
 *   and the upright mgmt square at (SQ_CX, y − S1_MGMT_DY).
 * - A *filled holon* glyph (recursive mode) has the same shape at every level:
 *   an op circle of radius HOLON_OPS_R and a management frame rotated by
 *   HOLON_ROTATION, centred on the circle's rotated vertical — the circle and
 *   the frame share one axis — plus the S3* ▽ and S2 △ markers in the gap
 *   between them (S3* left of the axis, S2 right, as in the one-level
 *   layout). The frame shows the child metasystem (along the axis, S3 next to
 *   the circle); the circle shows the child's own S1 glyphs, laid out by this
 *   same function one level deeper.
 *
 * Child content is mapped into its window by a similarity transform
 * (`Similarity`, Konva group attributes), so nested levels compose by
 * plain group nesting.
 */

import type { S1Unit, VsmSystem } from '../types';
import {
  CIRCLE_X,
  CIRCLE_R,
  SQ_CX,
  SQ_W,
  SQ_H,
  S1_MGMT_DY,
  S5,
  S3,
  MINI_FRAME_PAD,
  MINI_FRAME_PAD_X,
  HOLON_ROTATION,
  HOLON_OPS_R,
  HOLON_META_SCALE,
  HOLON_GAP,
  HOLON_OPS_INSET,
  HOLON_TRIANGLE_W,
  HOLON_TRIANGLE_H,
  HOLON_TRIANGLE_AXIAL,
  HOLON_TRIANGLE_SIDE,
} from './constants';
import { rowY } from './rows';

// ── Types ─────────────────────────────────────────────────────────────────────

export interface Pt {
  x: number;
  y: number;
}

export interface CircleGeom {
  x: number;
  y: number;
  r: number;
}

/** A rectangle given by its centre, size and rotation (degrees, clockwise). */
export interface BoxGeom {
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number;
}

/**
 * Similarity transform in Konva group terms: a point p maps to
 * `(x, y) + R(rotation) · scale · (p − (offsetX, offsetY))`.
 */
export interface Similarity {
  x: number;
  y: number;
  rotation: number;
  scale: number;
  offsetX: number;
  offsetY: number;
}

/** Interior of a filled holon: the child system mapped into circle and frame. */
export interface HolonFill {
  child: VsmSystem;
  /**
   * Glyphs of the child's S1 units, in child-canonical coordinates. Laid out
   * lazily on first read (see {@link layoutUnits}).
   */
  readonly units: UnitGlyph[];
  /** Child coords → parent coords for the op-circle window (child S1 units). */
  ops: Similarity;
  /** Clip circle of the op window, in child coordinates. */
  opsClip: CircleGeom;
  /** Child coords → parent coords for the frame window (child metasystem). */
  meta: Similarity;
  /**
   * Clip rectangle of the frame window (top-left + size), in child
   * coordinates: the S5/S4/S3 bars and the spine connectors between them.
   * Links that leave the bars sideways (S3 elbows to S3* and S2, S4↔future env)
   * would only show as clipped stubs, so the frame padding stays empty.
   */
  metaClip: { x: number; y: number; width: number; height: number };
}

/** Geometry of one S1 unit in its diagram's coordinates. */
export interface UnitGlyph {
  op: CircleGeom;
  mgmt: BoxGeom;
  /** Present when the unit is a holon filled with its child system. */
  fill?: HolonFill;
  /** S3* ▽ marker in the circle–frame gap (filled holons only), 3 vertices. */
  s3star?: Pt[];
  /** S2 △ marker in the circle–frame gap (filled holons only), 3 vertices. */
  s2?: Pt[];
}

// ── Holon glyph constants (derived) ───────────────────────────────────────────

/** Child metasystem box (S5/S4/S3 bars + padding), child-canonical coords. */
export const META_BOX = {
  x: S5.x - MINI_FRAME_PAD_X,
  y: S5.y - MINI_FRAME_PAD,
  width: S5.width + 2 * MINI_FRAME_PAD_X,
  height: S3.y + S3.height - S5.y + 2 * MINI_FRAME_PAD,
};

/** Clip of the frame window: exactly the bars' bounds, child-canonical coords. */
const META_CLIP = {
  x: S5.x,
  y: S5.y,
  width: S5.width,
  height: S3.y + S3.height - S5.y,
};

/** Size of a filled holon's management frame (constant at every level). */
export const HOLON_FRAME_W = META_BOX.width * HOLON_META_SCALE;
export const HOLON_FRAME_H = META_BOX.height * HOLON_META_SCALE;

/** Distance along the holon axis from the op-circle centre to the frame centre. */
export const HOLON_AXIS_D = HOLON_OPS_R + HOLON_GAP + HOLON_FRAME_H / 2;

const DEG = Math.PI / 180;

// ── Pure geometry helpers ─────────────────────────────────────────────────────

/** Rotate a vector by `deg` degrees clockwise (y-down screen coordinates). */
export function rotate(p: Pt, deg: number): Pt {
  const c = Math.cos(deg * DEG);
  const s = Math.sin(deg * DEG);
  return { x: p.x * c - p.y * s, y: p.x * s + p.y * c };
}

/** Apply a similarity transform to a point. */
export function applySimilarity(t: Similarity, p: Pt): Pt {
  const r = rotate({ x: (p.x - t.offsetX) * t.scale, y: (p.y - t.offsetY) * t.scale }, t.rotation);
  return { x: t.x + r.x, y: t.y + r.y };
}

/** The identity similarity (top-level diagram coordinates). */
export const IDENTITY: Similarity = { x: 0, y: 0, rotation: 0, scale: 1, offsetX: 0, offsetY: 0 };

/** `outer ∘ inner`: maps p to `outer(inner(p))` (e.g. window transforms down the levels). */
export function composeSimilarity(outer: Similarity, inner: Similarity): Similarity {
  const origin = applySimilarity(outer, applySimilarity(inner, { x: 0, y: 0 }));
  return {
    x: origin.x,
    y: origin.y,
    rotation: outer.rotation + inner.rotation,
    scale: outer.scale * inner.scale,
    offsetX: 0,
    offsetY: 0,
  };
}

/** The four corners of a (rotated) box, clockwise from top-left. */
export function boxCorners(b: BoxGeom): Pt[] {
  return [
    { x: -b.w / 2, y: -b.h / 2 },
    { x: b.w / 2, y: -b.h / 2 },
    { x: b.w / 2, y: b.h / 2 },
    { x: -b.w / 2, y: b.h / 2 },
  ].map((p) => {
    const r = rotate(p, b.rotation);
    return { x: b.x + r.x, y: b.y + r.y };
  });
}

/** Axis-aligned bounds of a (rotated) box. */
export function boxBounds(b: BoxGeom): { x0: number; y0: number; x1: number; y1: number } {
  const cs = boxCorners(b);
  return {
    x0: Math.min(...cs.map((p) => p.x)),
    y0: Math.min(...cs.map((p) => p.y)),
    x1: Math.max(...cs.map((p) => p.x)),
    y1: Math.max(...cs.map((p) => p.y)),
  };
}

/**
 * Distance from the centre of a (rotated) box to its outline along the
 * horizontal through the centre — where a horizontal channel rung meets it.
 */
export function boxHalfWidthAtCentre(b: BoxGeom): number {
  const c = Math.abs(Math.cos(b.rotation * DEG));
  const s = Math.abs(Math.sin(b.rotation * DEG));
  return Math.min(c > 1e-9 ? b.w / 2 / c : Infinity, s > 1e-9 ? b.h / 2 / s : Infinity);
}

/** Minimal enclosing circle of a point set (Welzl, deterministic order). */
export function enclosingCircle(points: Pt[]): CircleGeom {
  if (points.length === 0) return { x: 0, y: 0, r: 0 };
  // Deterministic shuffle (LCG) keeps the expected linear running time
  // without making the layout depend on Math.random().
  const p = points.slice();
  let seed = 0x2545f491;
  for (let i = p.length - 1; i > 0; i--) {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    const j = seed % (i + 1);
    [p[i], p[j]] = [p[j], p[i]];
  }
  const eps = 1e-7;
  const inside = (c: CircleGeom, q: Pt) => Math.hypot(q.x - c.x, q.y - c.y) <= c.r + eps;
  const two = (a: Pt, b: Pt): CircleGeom => ({
    x: (a.x + b.x) / 2,
    y: (a.y + b.y) / 2,
    r: Math.hypot(a.x - b.x, a.y - b.y) / 2,
  });
  const three = (a: Pt, b: Pt, c: Pt): CircleGeom => {
    const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
    if (Math.abs(d) < 1e-12) {
      // collinear: the widest pair spans the circle
      const cands = [two(a, b), two(a, c), two(b, c)];
      return cands.reduce((m, k) => (k.r > m.r ? k : m));
    }
    const a2 = a.x * a.x + a.y * a.y;
    const b2 = b.x * b.x + b.y * b.y;
    const c2 = c.x * c.x + c.y * c.y;
    const x = (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / d;
    const y = (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d;
    return { x, y, r: Math.hypot(a.x - x, a.y - y) };
  };
  let c: CircleGeom = { x: p[0].x, y: p[0].y, r: 0 };
  for (let i = 1; i < p.length; i++) {
    if (inside(c, p[i])) continue;
    c = { x: p[i].x, y: p[i].y, r: 0 };
    for (let j = 0; j < i; j++) {
      if (inside(c, p[j])) continue;
      c = two(p[i], p[j]);
      for (let k = 0; k < j; k++) {
        if (!inside(c, p[k])) c = three(p[i], p[j], p[k]);
      }
    }
  }
  return c;
}

/** Stroke allowance so outlines stay inside the enclosing circle. */
const OUTLINE_MARGIN = 1.5;
const CIRCLE_SAMPLES = 32;

/** Outline points of a glyph (circle polygon circumscribing the op circle, box and marker corners). */
export function glyphOutline(g: UnitGlyph): Pt[] {
  // Circumscribed polygon: vertices at r / cos(π/n) so the polygon contains the circle
  const rr = (g.op.r + OUTLINE_MARGIN) / Math.cos(Math.PI / CIRCLE_SAMPLES);
  const pts: Pt[] = [];
  for (let k = 0; k < CIRCLE_SAMPLES; k++) {
    const a = (2 * Math.PI * k) / CIRCLE_SAMPLES;
    pts.push({ x: g.op.x + rr * Math.cos(a), y: g.op.y + rr * Math.sin(a) });
  }
  const m = { ...g.mgmt, w: g.mgmt.w + 2 * OUTLINE_MARGIN, h: g.mgmt.h + 2 * OUTLINE_MARGIN };
  return pts.concat(boxCorners(m), g.s3star ?? [], g.s2 ?? []);
}

// ── Glyph layout (pure, recursive) ────────────────────────────────────────────

/** The one-level S1 glyph at row centre `y`. */
export function plainGlyph(y: number): UnitGlyph {
  return {
    op: { x: CIRCLE_X, y, r: CIRCLE_R },
    mgmt: { x: SQ_CX, y: y - S1_MGMT_DY, w: SQ_W, h: SQ_H, rotation: 0 },
  };
}

/**
 * The chain of systems from the root down to the one being laid out — used
 * to stop at a system that contains itself (a cycle in the data), which
 * would otherwise recurse forever.
 */
export interface SystemPath {
  system: VsmSystem;
  parent?: SystemPath;
}

function onPath(system: VsmSystem, path?: SystemPath): boolean {
  for (let p = path; p; p = p.parent) if (p.system === system) return true;
  return false;
}

/** Whether `unit` is drawn as a filled holon (its child system inside). */
function isFilled(unit: S1Unit, depth: number, path?: SystemPath): boolean {
  const child = unit.children;
  return !!child && depth >= 1 && child.s1.length > 0 && !onPath(child, path);
}

/**
 * Glyphs of all S1 units of `system`, filling holons with their child system
 * down to `depth` levels (0 = plain one-level glyphs, `Infinity` = the whole
 * tree). Pure; the child level is laid out by this very function, so every
 * level follows the same rule.
 *
 * Lazy: a filled holon's child glyphs (`fill.units`) are only laid out when
 * first read — the renderer reads them for holons it actually draws — so
 * the cost follows what is on screen, not the size of the tree (shared
 * sub-systems are not expanded up front either). A system that already
 * appears on the path from the root is not filled again (cycle guard).
 *
 * @param ancestors - Systems above `system` (for the cycle guard).
 */
export function layoutUnits(system: VsmSystem, depth: number, ancestors?: SystemPath): UnitGlyph[] {
  const path: SystemPath = { system, parent: ancestors };
  return system.s1.map((unit, i) => layoutUnit(unit, rowY(i), depth, path));
}

/**
 * Glyph of one S1 unit at row centre `y` (see {@link layoutUnits}).
 *
 * @param path - The system this unit belongs to and its ancestors.
 */
export function layoutUnit(unit: S1Unit, y: number, depth: number, path?: SystemPath): UnitGlyph {
  if (!isFilled(unit, depth, path)) return plainGlyph(y);
  return { ...holonShape(y), fill: holonFill(y, unit.children!, depth, path) };
}

/**
 * Outline of a unit's glyph without its interior: all a parent needs to fit
 * its child units into the op circle (a filled holon has a fixed shape).
 */
function glyphShape(unit: S1Unit, y: number, depth: number, path: SystemPath): UnitGlyph {
  return isFilled(unit, depth, path) ? holonShape(y) : plainGlyph(y);
}

/** The fixed outline of a filled holon at row centre `y`: circle, frame, markers. */
function holonShape(y: number): UnitGlyph {
  const op = { x: CIRCLE_X, y, r: HOLON_OPS_R };
  // Frame centre on the circle's vertical rotated by HOLON_ROTATION
  const axis = rotate({ x: 0, y: -HOLON_AXIS_D }, HOLON_ROTATION);
  const mgmt = {
    x: op.x + axis.x,
    y: op.y + axis.y,
    w: HOLON_FRAME_W,
    h: HOLON_FRAME_H,
    rotation: HOLON_ROTATION,
  };
  return { op, mgmt, ...holonMarkers(op) };
}

/** Interior of a filled holon at row centre `y` holding `child`. */
function holonFill(y: number, child: VsmSystem, depth: number, path?: SystemPath): HolonFill {
  const childPath: SystemPath = { system: child, parent: path };
  const op = { x: CIRCLE_X, y };
  const mgmt = holonShape(y).mgmt;

  // Op window: the child's S1 glyphs, scaled so their minimal enclosing
  // circle fits the op circle (centred on it), upright like the top level.
  // Only the child glyphs' outlines are needed here.
  const shapes = child.s1.map((u, i) => glyphShape(u, rowY(i), depth - 1, childPath));
  const opsClip = enclosingCircle(shapes.flatMap(glyphOutline));
  const ops: Similarity = {
    x: op.x,
    y: op.y,
    rotation: 0,
    scale: (HOLON_OPS_R - HOLON_OPS_INSET) / opsClip.r,
    offsetX: opsClip.x,
    offsetY: opsClip.y,
  };

  // Frame window: the child metasystem box mapped onto the frame, rotated
  // with it, so its vertical (S5 → S3) runs along the holon axis.
  const meta: Similarity = {
    x: mgmt.x,
    y: mgmt.y,
    rotation: HOLON_ROTATION,
    scale: HOLON_META_SCALE,
    offsetX: META_BOX.x + META_BOX.width / 2,
    offsetY: META_BOX.y + META_BOX.height / 2,
  };

  let units: UnitGlyph[] | undefined;
  return {
    child,
    // laid out on first read, then kept (same result every time)
    get units() {
      return (units ??= layoutUnits(child, depth - 1, path));
    },
    ops,
    opsClip,
    meta,
    metaClip: { ...META_CLIP },
  };
}

/**
 * S3* ▽ and S2 △ markers in the circle–frame gap, in the frame's rotated
 * orientation: S3* left of the axis with its tip toward the circle (towards
 * the operations it audits), S2 right of the axis with its tip toward the
 * frame — like the one-level triangles between S3 and the S1 column.
 */
function holonMarkers(op: CircleGeom): { s3star: Pt[]; s2: Pt[] } {
  // frame-local axes: x across the axis (right), y along it toward the circle
  const local = (cx: number, cy: number, lx: number, ly: number): Pt => {
    const r = rotate({ x: cx + lx, y: cy + ly }, HOLON_ROTATION);
    return { x: op.x + r.x, y: op.y + r.y };
  };
  const w = HOLON_TRIANGLE_W / 2;
  const h = HOLON_TRIANGLE_H / 2;
  const a = -HOLON_TRIANGLE_AXIAL; // toward the frame = −y in frame-local coords
  const side = HOLON_TRIANGLE_SIDE;
  return {
    s3star: [local(-side, a, -w, -h), local(-side, a, w, -h), local(-side, a, 0, h)],
    s2: [local(side, a, -w, h), local(side, a, w, h), local(side, a, 0, -h)],
  };
}

// ── Holon paths ───────────────────────────────────────────────────────────────

/** A filled holon placed in top-level coordinates. */
export interface PlacedHolon {
  /** The holon's glyph, in the coordinates of the diagram it is drawn in. */
  glyph: UnitGlyph & { fill: HolonFill };
  /** Maps that diagram's coordinates to top-level (stage content) coordinates. */
  world: Similarity;
}

/**
 * Follow a holon path — S1 indices, outermost first — down the glyph tree of
 * the rendered system, composing the op-window transforms on the way.
 *
 * @returns the filled holons along the path with their world transforms, or
 * `null` when a step is not a filled holon (e.g. beyond the recursion depth),
 * i.e. the path does not match what is drawn.
 */
export function placeHolonPath(glyphs: UnitGlyph[], indices: number[]): PlacedHolon[] | null {
  const placed: PlacedHolon[] = [];
  let level = glyphs;
  let world = IDENTITY;
  for (const i of indices) {
    const glyph = level[i];
    if (!glyph?.fill) return null;
    placed.push({ glyph: glyph as PlacedHolon['glyph'], world });
    world = composeSimilarity(world, glyph.fill.ops);
    level = glyph.fill.units;
  }
  return placed;
}
