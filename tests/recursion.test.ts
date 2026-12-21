/**
 * Recursive rendering + infinite zoom — tests
 *
 * Covers:
 * - layoutUnits(): the pure, recursive glyph layout — exact 45° holon axis,
 *   child content fitted into circle and frame, same glyph at every level,
 *   no overlaps between neighbouring rows
 * - renderOpsWindow()/renderMetaWindow()/renderUnitsLayer() drawing filled
 *   holons from that layout, down to `depth` levels
 * - channels, eye-loops and the selection highlight following the glyphs
 * - VsmRenderer API: setRecursive / setRecursionDepth / setInfiniteZoom
 * - recursive mode auto-enabling infinite zoom (deep levels are sub-pixel at
 *   the default MAX_ZOOM clamp otherwise)
 * - wheel zoom composing with the zoomIn/zoomOut buttons (internal state sync)
 *
 * Konva is fully mocked, so tests run in jsdom without a real canvas.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { VsmRenderer } from '../src/VsmRenderer';
import { renderUnitsLayer } from '../src/renderers/UnitsRenderer';
import {
  createOpsWindow,
  createMetaWindow,
  buildHolon,
  updateHolonDetail,
  withHolonStep,
  groupTransform,
  type HolonView,
} from '../src/renderers/RecursionRenderer';
import { renderEnvironmentLayer } from '../src/renderers/EnvironmentRenderer';
import { renderChannelLayer } from '../src/renderers/ChannelRenderer';
import type { VsmSystem, VsmEvent, S1Unit, ChannelVisibility } from '../src/types';
import { COLORS } from '../src/utils/palette';
import {
  MAX_ZOOM,
  MIN_ZOOM,
  DEFAULT_RECURSION_DEPTH,
  MAX_INF_ZOOM,
  MIN_INF_ZOOM,
  CIRCLE_X,
  CIRCLE_R,
  SQ_CX,
  SQ_W,
  SQ_H,
  S1_MGMT_DY,
  S5,
  S4,
  S3,
  S2,
  S3STAR,
  CMD_L,
  CMD_R,
  ROW_0,
  HOLON_ROTATION,
  HOLON_OPS_R,
  HOLON_META_SCALE,
  HOLON_GAP,
  HOLON_OPS_INSET,
  HOLON_LOD_MIN_PX,
  HOLON_TRIANGLE_W,
  HOLON_TRIANGLE_H,
  HOLON_TRIANGLE_AXIAL,
  HOLON_TRIANGLE_SIDE,
  HOLON_AXIS_D,
  HOLON_FRAME_W,
  HOLON_FRAME_H,
  META_BOX,
  rowY,
  layoutUnits,
  layoutUnit,
  placeHolonPath,
  plainGlyph,
  applySimilarity,
  composeSimilarity,
  holonDetail,
  holonOnScreen,
  holonRadiusPx,
  IDENTITY,
  type Viewport,
  rotate,
  boxCorners,
  boxBounds,
  boxHalfWidthAtCentre,
  glyphOutline,
  enclosingCircle,
  type BoxGeom,
  type CircleGeom,
  type Pt,
  type UnitGlyph,
} from '../src/layout';

// ============================================================================
// Konva mock (same shape as VsmRenderer.test.ts / renderers.test.ts)
// registry.shapes counts every constructed shape; registry.groups every Group
// ============================================================================

const mockContainerEl = document.createElement('div');

type MockEventHandler = (arg?: object) => void;

const mockStageHandlers: Record<string, MockEventHandler> = {};

// Current mock stage scale — scale() writes it, scaleX() reads it, so the
// wheel handler's internal-state sync (this.zoom = stage.scaleX()) works
let mockScale = 1;
// Current mock stage position — position() writes it, x()/y() read it
let mockPos = { x: 0, y: 0 };

const mockStage = {
  draggable: vi.fn(),
  add: vi.fn(),
  on: vi.fn((event: string, handler: MockEventHandler) => {
    for (const e of event.split(' ')) mockStageHandlers[e] = handler;
  }),
  batchDraw: vi.fn(),
  scale: vi.fn(),
  position: vi.fn(),
  size: vi.fn(),
  scaleX: vi.fn(() => 1),
  x: vi.fn(() => 0),
  y: vi.fn(() => 0),
  getPointerPosition: vi.fn(() => ({ x: 100, y: 100 })),
  container: vi.fn(() => mockContainerEl),
  destroy: vi.fn(),
};

const registry = vi.hoisted(() => ({
  groups: [] as Array<{
    handlers: Map<string, MockEventHandler[]>;
    fire: (event: string, arg?: object) => void;
    add: ReturnType<typeof vi.fn>;
    visible: ReturnType<typeof vi.fn>;
    destroyChildren: ReturnType<typeof vi.fn>;
    opts?: Record<string, unknown>;
  }>,
  shapes: 0,
  rects: [] as Array<Record<string, unknown>>,
  circles: [] as Array<Record<string, unknown>>,
  lines: [] as number[][],
  /** Every Line with its options and handlers (markers are clickable lines). */
  lineShapes: [] as Array<{
    opts: Record<string, unknown>;
    fire: (event: string, arg?: object) => void;
  }>,
  paths: [] as string[],
}));

vi.mock('konva', () => {
  class Stage {
    constructor(_opts: object) {
      Object.assign(this, mockStage);
    }
  }

  class Layer {
    add = vi.fn();
    destroyChildren = vi.fn();
    batchDraw = vi.fn();
    getStage = vi.fn(() => mockStage);
  }

  class Group {
    handlers = new Map<string, MockEventHandler[]>();
    add = vi.fn();
    visible = vi.fn();
    destroyChildren = vi.fn();
    destroy = vi.fn();
    opts?: Record<string, unknown>;

    on = vi.fn((event: string, cb: MockEventHandler) => {
      for (const e of event.split(' ')) {
        const existing = this.handlers.get(e) || [];
        this.handlers.set(e, [...existing, cb]);
      }
    });

    fire(event: string, arg?: object) {
      (this.handlers.get(event) || []).forEach((cb) => cb(arg));
    }

    constructor(opts?: object) {
      this.opts = opts as Record<string, unknown>;
      registry.groups.push(this as unknown as (typeof registry.groups)[number]);
    }
  }

  class Path {
    fill = vi.fn();
    constructor(opts?: { data?: string }) {
      registry.shapes++;
      registry.paths.push(opts?.data ?? '');
    }
  }
  class Rect {
    fill = vi.fn();
    destroy = vi.fn();
    constructor(opts?: object) {
      registry.shapes++;
      registry.rects.push((opts ?? {}) as Record<string, unknown>);
    }
  }
  class Circle {
    fill = vi.fn();
    destroy = vi.fn();
    constructor(opts?: object) {
      registry.shapes++;
      registry.circles.push((opts ?? {}) as Record<string, unknown>);
    }
  }
  class Ellipse {
    destroy = vi.fn();
    constructor(_opts?: object) {
      registry.shapes++;
    }
  }
  class Line {
    fill = vi.fn();
    destroy = vi.fn();
    handlers = new Map<string, Array<(arg?: object) => void>>();
    on = vi.fn((event: string, cb: (arg?: object) => void) => {
      for (const e of event.split(' ')) {
        this.handlers.set(e, [...(this.handlers.get(e) || []), cb]);
      }
    });
    fire(event: string, arg?: object) {
      (this.handlers.get(event) || []).forEach((cb) => cb(arg));
    }
    constructor(opts?: { points?: number[] }) {
      registry.shapes++;
      registry.lines.push(opts?.points ?? []);
      registry.lineShapes.push({
        opts: (opts ?? {}) as Record<string, unknown>,
        fire: (event, arg) => this.fire(event, arg),
      });
    }
  }
  class Text {
    text = vi.fn();
    constructor(_opts?: object) {
      registry.shapes++;
    }
  }
  class Label {
    add = vi.fn();
    visible = vi.fn();
    position = vi.fn();
    getText = vi.fn(() => ({ text: vi.fn() }));
    constructor(_opts?: object) {
      registry.shapes++;
    }
  }
  class Tag {
    constructor(_opts?: object) {
      registry.shapes++;
    }
  }

  const konva = { Stage, Layer, Group, Path, Rect, Circle, Ellipse, Line, Text, Label, Tag };
  return { default: konva, ...konva };
});

import Konva from 'konva';

// ============================================================================
// Fixtures
// ============================================================================

const ALL_CHANNELS: ChannelVisibility = {
  a: true,
  b: true,
  c: true,
  d: true,
  e: true,
  f: true,
  g: false,
};

function makeMetasystem(id: string) {
  return {
    s2: { id: `${id}-s2` },
    s3: { id: `${id}-s3` },
    s3star: { id: `${id}-s3star` },
    s4: { id: `${id}-s4` },
    s5: { id: `${id}-s5` },
  };
}

function makeSystem(id: string, s1: S1Unit[]): VsmSystem {
  return {
    id,
    name: `System ${id}`,
    s1,
    metasystem: makeMetasystem(id),
    environments: s1.map((u) => ({ id: `env-${u.id}`, s1Id: u.id })),
    futureEnvironment: { id: `${id}-future` },
  };
}

function makeUnit(id: string, children?: VsmSystem): S1Unit {
  return {
    id,
    name: `Unit ${id}`,
    operation: { id: `op-${id}` },
    management: { id: `mgmt-${id}` },
    ...(children ? { children } : {}),
  };
}

/** A chain of nested systems: the single top unit is a holon `depth` links deep. */
function makeChain(depth: number): VsmSystem {
  const child = depth > 0 ? makeChain(depth - 1) : undefined;
  return makeSystem(`chain-${depth}`, [makeUnit(`u-${depth}`, child)]);
}

function makeContainer(): HTMLElement {
  const el = document.createElement('div');
  document.body.appendChild(el);
  return el;
}

function makeRenderer(
  overrides: {
    system?: VsmSystem;
    onEvent?: (e: VsmEvent) => void;
    recursive?: boolean;
    recursionDepth?: number;
    infiniteZoom?: boolean;
    drillOnDoubleClick?: boolean;
  } = {}
): VsmRenderer {
  return new VsmRenderer({
    container: makeContainer(),
    system: overrides.system ?? makeSystem('root', [makeUnit('u0'), makeUnit('u1')]),
    onEvent: overrides.onEvent,
    recursive: overrides.recursive,
    recursionDepth: overrides.recursionDepth,
    infiniteZoom: overrides.infiniteZoom,
    drillOnDoubleClick: overrides.drillOnDoubleClick,
  });
}

function mockLayer() {
  return new (Konva as unknown as { Layer: new () => Konva.Layer }).Layer();
}

function lastScaleX(): number {
  const calls = mockStage.scale.mock.calls as Array<[{ x: number }]>;
  return calls[calls.length - 1][0].x;
}

beforeEach(() => {
  registry.groups.length = 0;
  registry.shapes = 0;
  registry.rects.length = 0;
  registry.circles.length = 0;
  registry.lines.length = 0;
  registry.lineShapes.length = 0;
  registry.paths.length = 0;
  Object.keys(mockStageHandlers).forEach((k) => delete mockStageHandlers[k]);
  vi.clearAllMocks();
  mockStage.on.mockImplementation((event: string, handler: MockEventHandler) => {
    for (const e of event.split(' ')) mockStageHandlers[e] = handler;
  });
  mockScale = 1;
  mockStage.scale.mockImplementation((v?: { x: number }) => {
    if (v && typeof v.x === 'number') mockScale = v.x;
  });
  mockStage.scaleX.mockImplementation(() => mockScale);
  mockPos = { x: 0, y: 0 };
  mockStage.position.mockImplementation((v?: { x: number; y: number }) => {
    if (v) mockPos = { x: v.x, y: v.y };
  });
  mockStage.x.mockImplementation(() => mockPos.x);
  mockStage.y.mockImplementation(() => mockPos.y);
  mockStage.getPointerPosition.mockReturnValue({ x: 100, y: 100 });
  mockStage.container.mockReturnValue(mockContainerEl);
});

// ============================================================================
// Glyph layout — pure geometry (layout/holon.ts)
// ============================================================================

/** Gap between a (rotated) box and a circle; negative when they overlap. */
function boxCircleGap(b: BoxGeom, c: CircleGeom): number {
  const p = rotate({ x: c.x - b.x, y: c.y - b.y }, -b.rotation);
  const dx = Math.max(0, Math.abs(p.x) - b.w / 2);
  const dy = Math.max(0, Math.abs(p.y) - b.h / 2);
  return Math.hypot(dx, dy) - c.r;
}

/** Separating-axis test for two (rotated) boxes. */
function boxesSeparated(a: BoxGeom, b: BoxGeom): boolean {
  const ca = boxCorners(a);
  const cb = boxCorners(b);
  const axes = [a.rotation, a.rotation + 90, b.rotation, b.rotation + 90].map((deg) =>
    rotate({ x: 1, y: 0 }, deg)
  );
  return axes.some((ax) => {
    const pa = ca.map((p) => p.x * ax.x + p.y * ax.y);
    const pb = cb.map((p) => p.x * ax.x + p.y * ax.y);
    return Math.max(...pa) < Math.min(...pb) || Math.max(...pb) < Math.min(...pa);
  });
}

/** Distance of point p from the line through a with direction (unit) d. */
function offAxis(p: Pt, a: Pt, d: Pt): number {
  return Math.abs((p.x - a.x) * d.y - (p.y - a.y) * d.x);
}

function segDist(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

/** Gap between two convex polygons; negative when they overlap (SAT). */
function polyGap(P: Pt[], Q: Pt[]): number {
  const axes = [P, Q].flatMap((poly) =>
    poly.map((a, i) => {
      const b = poly[(i + 1) % poly.length];
      return { x: a.y - b.y, y: b.x - a.x };
    })
  );
  const separated = axes.some((ax) => {
    const pa = P.map((p) => p.x * ax.x + p.y * ax.y);
    const pb = Q.map((p) => p.x * ax.x + p.y * ax.y);
    return Math.max(...pa) < Math.min(...pb) || Math.max(...pb) < Math.min(...pa);
  });
  if (!separated) return -1;
  const edgeDist = (pts: Pt[], poly: Pt[]) =>
    Math.min(...pts.flatMap((p) => poly.map((a, i) => segDist(p, a, poly[(i + 1) % poly.length]))));
  return Math.min(edgeDist(P, Q), edgeDist(Q, P));
}

/** Gap between a convex polygon and a circle; negative when they overlap. */
function polyCircleGap(P: Pt[], c: CircleGeom): number {
  const inside = P.every((a, i) => {
    const b = P[(i + 1) % P.length];
    return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) >= 0;
  });
  if (inside) return -1;
  return Math.min(...P.map((a, i) => segDist(c, a, P[(i + 1) % P.length]))) - c.r;
}

const rectPoly = (x0: number, y0: number, x1: number, y1: number): Pt[] => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

/** Unit vector of the holon axis (circle → frame). */
const AXIS = rotate({ x: 0, y: -1 }, HOLON_ROTATION);

describe('layoutUnits() — plain glyphs', () => {
  it('lays out plain units exactly like a one-level rendering', () => {
    const glyphs = layoutUnits(makeSystem('p', [makeUnit('a'), makeUnit('b')]), 10);
    glyphs.forEach((g, i) => {
      expect(g.fill).toBeUndefined();
      expect(g.op).toEqual({ x: CIRCLE_X, y: rowY(i), r: CIRCLE_R });
      expect(g.mgmt).toEqual({
        x: SQ_CX,
        y: rowY(i) - S1_MGMT_DY,
        w: SQ_W,
        h: SQ_H,
        rotation: 0,
      });
    });
  });

  it('depth 0 keeps holons plain (no fill)', () => {
    const [g] = layoutUnits(makeChain(3), 0);
    expect(g.fill).toBeUndefined();
    expect(g).toEqual(plainGlyph(ROW_0));
  });

  it('fills exactly `depth` levels of a deep chain', () => {
    const filledLevels = (g: UnitGlyph): number => (g.fill ? 1 + filledLevels(g.fill.units[0]) : 0);
    expect(filledLevels(layoutUnits(makeChain(12), 3)[0])).toBe(3);
    expect(filledLevels(layoutUnits(makeChain(12), 10)[0])).toBe(10);
    expect(filledLevels(layoutUnits(makeChain(12), Infinity)[0])).toBe(12);
  });
});

describe('layoutUnits() — filled holon glyph', () => {
  const childOf = (rows: number) =>
    makeSystem(
      `c${rows}`,
      Array.from({ length: rows }, (_, k) => makeUnit(`r${rows}-${k}`, makeChain(2)))
    );

  it.each([1, 2, 5])('frame and circle share the exact %s-row-independent 45° axis', (rows) => {
    const [g] = layoutUnits(makeSystem('t', [makeUnit('h', childOf(rows))]), 3);
    expect(HOLON_ROTATION).toBe(45);
    // op circle keeps the one-level position, enlarged
    expect(g.op).toEqual({ x: CIRCLE_X, y: ROW_0, r: HOLON_OPS_R });
    // frame centre on the circle's vertical rotated 45° clockwise
    expect(g.mgmt.x - g.op.x).toBeCloseTo(HOLON_AXIS_D * Math.SQRT1_2, 9);
    expect(g.mgmt.y - g.op.y).toBeCloseTo(-HOLON_AXIS_D * Math.SQRT1_2, 9);
    expect(g.mgmt.rotation).toBe(HOLON_ROTATION);
    expect(g.fill!.meta.rotation).toBe(HOLON_ROTATION);
    // same frame size whatever the child looks like
    expect(g.mgmt.w).toBeCloseTo(HOLON_FRAME_W, 9);
    expect(g.mgmt.h).toBeCloseTo(HOLON_FRAME_H, 9);
  });

  it('maps the child metasystem along the axis: S5 far end, S3 next to the circle', () => {
    const [g] = layoutUnits(makeChain(3), 3);
    const meta = g.fill!.meta;
    const barCentre = (b: { x: number; y: number; width: number; height: number }) =>
      applySimilarity(meta, { x: b.x + b.width / 2, y: b.y + b.height / 2 });
    const s5 = barCentre(S5);
    const s4 = barCentre(S4);
    const s3 = barCentre(S3);
    // all bar centres on the circle→frame axis
    for (const p of [s5, s4, s3]) expect(offAxis(p, g.op, AXIS)).toBeLessThan(1e-9);
    // ordered along the axis: circle < S3 < S4 < S5
    const along = (p: Pt) => (p.x - g.op.x) * AXIS.x + (p.y - g.op.y) * AXIS.y;
    expect(along(s3)).toBeGreaterThan(g.op.r);
    expect(along(s4)).toBeGreaterThan(along(s3));
    expect(along(s5)).toBeGreaterThan(along(s4));
    // the child metasystem box fills the frame exactly
    const c = applySimilarity(meta, {
      x: META_BOX.x + META_BOX.width / 2,
      y: META_BOX.y + META_BOX.height / 2,
    });
    expect(c.x).toBeCloseTo(g.mgmt.x, 9);
    expect(c.y).toBeCloseTo(g.mgmt.y, 9);
    expect(META_BOX.width * meta.scale).toBeCloseTo(g.mgmt.w, 9);
    expect(META_BOX.height * meta.scale).toBeCloseTo(g.mgmt.h, 9);
  });

  it.each([1, 2, 5])('fits every %s-row child S1 unit inside the op circle', (rows) => {
    const [g] = layoutUnits(makeSystem('t', [makeUnit('h', childOf(rows))]), 3);
    const fill = g.fill!;
    // the enclosing circle of the child's S1 glyphs is centred on the op circle
    const centre = applySimilarity(fill.ops, fill.opsClip);
    expect(centre.x).toBeCloseTo(g.op.x, 9);
    expect(centre.y).toBeCloseTo(g.op.y, 9);
    for (const u of fill.units) {
      for (const p of glyphOutline(u)) {
        const q = applySimilarity(fill.ops, p);
        expect(Math.hypot(q.x - g.op.x, q.y - g.op.y)).toBeLessThanOrEqual(
          HOLON_OPS_R - HOLON_OPS_INSET + 1e-6
        );
      }
    }
  });

  it('every level has the same glyph shape and screen orientation (self-similar)', () => {
    const [top] = layoutUnits(makeChain(6), 6);
    let g = top;
    let screenRotation = 0;
    for (let level = 0; level < 6; level++) {
      // same shape, in its own diagram's coordinates
      expect(g.op.r).toBe(HOLON_OPS_R);
      expect(g.mgmt.rotation).toBe(HOLON_ROTATION);
      expect(g.mgmt.x - g.op.x).toBeCloseTo(top.mgmt.x - top.op.x, 9);
      expect(g.mgmt.y - g.op.y).toBeCloseTo(top.mgmt.y - top.op.y, 9);
      // ...and the op windows add no rotation, so on screen it is the same too
      expect(screenRotation).toBe(0);
      screenRotation += g.fill!.ops.rotation;
      g = g.fill!.units[0];
    }
  });

  it('unmapped env slices of the child do not change the layout', () => {
    const plain = layoutUnits(makeChain(2), 3)[0];
    const child = makeChain(1);
    child.environments.push({ id: 'unmapped-slice', s1Id: '' });
    const withSlice = layoutUnit(makeUnit('u-2', child), ROW_0, 3);
    expect(withSlice.op).toEqual(plain.op);
    expect(withSlice.mgmt).toEqual(plain.mgmt);
    expect(withSlice.fill!.ops).toEqual(plain.fill!.ops);
  });

  it('neighbouring filled holons never overlap, and the frame clears S3 and S2', () => {
    const glyphs = layoutUnits(
      makeSystem('col', [
        makeUnit('a', makeChain(2)),
        makeUnit('b', makeChain(2)),
        makeUnit('c', makeChain(2)),
      ]),
      3
    );
    const MIN_GAP = 4;
    for (let i = 0; i < glyphs.length; i++) {
      const g = glyphs[i];
      // circle ↔ own frame: separated by the axis gap
      expect(boxCircleGap(g.mgmt, g.op)).toBeGreaterThanOrEqual(HOLON_GAP - 1e-9);
      for (let j = 0; j < glyphs.length; j++) {
        if (i === j) continue;
        const h = glyphs[j];
        expect(boxCircleGap(g.mgmt, h.op)).toBeGreaterThan(MIN_GAP);
        expect(Math.hypot(g.op.x - h.op.x, g.op.y - h.op.y) - g.op.r - h.op.r).toBeGreaterThan(
          MIN_GAP
        );
        expect(boxesSeparated(g.mgmt, h.mgmt)).toBe(true);
      }
    }
    // the top frame stays below the parent S3 bar and left of the S2 triangle
    const b = boxBounds(glyphs[0].mgmt);
    expect(b.y0).toBeGreaterThan(S3.y + S3.height + MIN_GAP);
    expect(Math.max(...glyphs.map((g) => boxBounds(g.mgmt).x1))).toBeLessThan(S2.cx - 30);
  });

  it('a plain unit next to filled holons does not overlap them either', () => {
    const glyphs = layoutUnits(
      makeSystem('mix', [
        makeUnit('a', makeChain(2)),
        makeUnit('leaf'),
        makeUnit('c', makeChain(2)),
      ]),
      3
    );
    const leaf = glyphs[1];
    for (const h of [glyphs[0], glyphs[2]]) {
      expect(boxCircleGap(leaf.mgmt, h.op)).toBeGreaterThan(0);
      expect(boxCircleGap(h.mgmt, leaf.op)).toBeGreaterThan(0);
      expect(boxesSeparated(leaf.mgmt, h.mgmt)).toBe(true);
    }
  });
});

describe('layoutUnits() — S3* / S2 markers in the circle–frame gap', () => {
  const across = rotate({ x: 1, y: 0 }, HOLON_ROTATION); // right of the axis
  const mid = (a: Pt, b: Pt) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  /** Centre of a marker's bounding box in frame orientation: halfway base-mid → tip. */
  const markerCentre = (t: Pt[]) => mid(mid(t[0], t[1]), t[2]);

  it('only filled holons get markers', () => {
    expect(plainGlyph(ROW_0).s3star).toBeUndefined();
    expect(plainGlyph(ROW_0).s2).toBeUndefined();
    const [g] = layoutUnits(makeChain(2), 2);
    expect(g.s3star).toHaveLength(3);
    expect(g.s2).toHaveLength(3);
  });

  it('S3* sits left of the axis pointing at the circle, S2 right of it pointing at the frame', () => {
    const [g] = layoutUnits(makeChain(2), 2);
    const C = { x: g.op.x, y: g.op.y };
    for (const [tri, side] of [
      [g.s3star!, -1],
      [g.s2!, 1],
    ] as const) {
      const c = markerCentre(tri);
      const rel = { x: c.x - C.x, y: c.y - C.y };
      expect(rel.x * AXIS.x + rel.y * AXIS.y).toBeCloseTo(HOLON_TRIANGLE_AXIAL, 9);
      expect(rel.x * across.x + rel.y * across.y).toBeCloseTo(side * HOLON_TRIANGLE_SIDE, 9);
      // size in frame orientation
      expect(Math.hypot(tri[1].x - tri[0].x, tri[1].y - tri[0].y)).toBeCloseTo(HOLON_TRIANGLE_W, 9);
      expect(
        Math.hypot(markerCentre(tri).x - tri[2].x, markerCentre(tri).y - tri[2].y)
      ).toBeCloseTo(HOLON_TRIANGLE_H / 2, 9);
    }
    const dist = (p: Pt) => Math.hypot(p.x - C.x, p.y - C.y);
    const s3base = mid(g.s3star![0], g.s3star![1]);
    const s2base = mid(g.s2![0], g.s2![1]);
    expect(dist(g.s3star![2])).toBeLessThan(dist(s3base)); // ▽ tip toward the operations
    expect(dist(g.s2![2])).toBeGreaterThan(dist(s2base)); // △ tip toward the management
  });

  it('markers count as part of the glyph outline (so a parent circle fits them)', () => {
    const [g] = layoutUnits(makeChain(2), 2);
    const outline = glyphOutline(g);
    for (const p of [...g.s3star!, ...g.s2!]) expect(outline).toContainEqual(p);
  });

  it('markers clear their own glyph, the neighbouring rows and the parent channels', () => {
    const glyphs = layoutUnits(
      makeSystem('col', [
        makeUnit('a', makeChain(2)),
        makeUnit('b', makeChain(2)),
        makeUnit('c', makeChain(2)),
      ]),
      3
    );
    const MIN_GAP = 2.5;
    const g = glyphs[1];
    const y = g.op.y;
    const obstacles: Array<{ what: string; gap: (t: Pt[]) => number }> = [
      { what: 'own circle', gap: (t) => polyCircleGap(t, g.op) },
      { what: 'own frame', gap: (t) => polyGap(t, boxCorners(g.mgmt)) },
      {
        what: 'connector',
        gap: (t) => Math.min(...t.map((p) => segDist(p, g.op, g.mgmt))) - 0.75,
      },
      ...[glyphs[0], glyphs[2]].flatMap((h) => [
        { what: 'neighbour circle', gap: (t: Pt[]) => polyCircleGap(t, h.op) },
        { what: 'neighbour frame', gap: (t: Pt[]) => polyGap(t, boxCorners(h.mgmt)) },
        { what: 'neighbour S3*', gap: (t: Pt[]) => polyGap(t, h.s3star!) },
        { what: 'neighbour S2', gap: (t: Pt[]) => polyGap(t, h.s2!) },
      ]),
      // parent channels around the row: c waves between circles, the d/e
      // command lines, the b audit rung into the circle
      { what: 'wave above', gap: (t) => polyGap(t, rectPoly(484.7, y - 68, 495.3, y - 44)) },
      { what: 'wave below', gap: (t) => polyGap(t, rectPoly(484.7, y + 44, 495.3, y + 68)) },
      {
        what: 'command lines',
        gap: (t) => polyGap(t, rectPoly(CMD_L - 2.25, y - 300, CMD_R + 2.25, y + 300)),
      },
      {
        what: 'audit rung',
        gap: (t) => polyGap(t, rectPoly(S3STAR.cx, y - 1.2, CIRCLE_X - HOLON_OPS_R - 2, y + 1.2)),
      },
    ];
    for (const tri of [g.s3star!, g.s2!]) {
      for (const o of obstacles) expect([o.what, o.gap(tri) >= MIN_GAP]).toEqual([o.what, true]);
    }
  });
});

describe('layoutUnits() — lazy layout and cycle guard', () => {
  /**
   * `b` units per level, all units of a level pointing at the same child
   * system — expanded eagerly this is b^d glyphs (4^10 ≈ 1M at depth 10).
   * `reads` records which systems' S1 lists were looked at.
   */
  function sharedTree(b: number, d: number, reads: Set<string>): VsmSystem {
    const watch = (sys: VsmSystem) =>
      new Proxy(sys, {
        get(target, key, receiver) {
          if (key === 's1') reads.add(target.id);
          return Reflect.get(target, key, receiver);
        },
      });
    let sys = watch(makeSystem('L0', [makeUnit('leaf')]));
    for (let k = 1; k <= d; k++) {
      const child = sys;
      sys = watch(
        makeSystem(
          `L${k}`,
          Array.from({ length: b }, (_, i) => makeUnit(`L${k}-${i}`, child))
        )
      );
    }
    return sys;
  }

  it('lays out one level ahead only, however large the tree', () => {
    const reads = new Set<string>();
    const glyphs = layoutUnits(sharedTree(4, 10, reads), Infinity); // L10 on top
    expect(glyphs).toHaveLength(4);
    // the top level, its holons' units (for their shapes) and their outlines
    expect([...reads].sort()).toEqual(['L10', 'L8', 'L9']);

    // reading a holon's units lays out exactly one more level
    const units = glyphs[0].fill!.units;
    expect(units).toHaveLength(4);
    expect(units[0].fill).toBeDefined();
    expect(reads.has('L7')).toBe(true);
    expect(reads.has('L6')).toBe(false);
    expect(glyphs[0].fill!.units).toBe(units); // computed once, then kept
  });

  it('a renderer draws such a tree at the default depth without expanding it', () => {
    expect(DEFAULT_RECURSION_DEPTH).toBe(Infinity);
    makeRenderer({ system: sharedTree(4, 10, new Set()), recursive: true });
    const opCircles = registry.circles.filter((c) => String(c.name ?? '').startsWith('s1-op'));
    expect(opCircles.length).toBeGreaterThan(4); // the top units and some interiors…
    expect(opCircles.length).toBeLessThan(300); // …not a million
  });

  it('does not expand a system that contains itself (cycle guard)', () => {
    const self = makeSystem('self', []);
    self.s1.push(makeUnit('loop', self));
    expect(layoutUnits(self, Infinity)[0].fill).toBeUndefined(); // plain, drawn with [+]

    // A → B → A: A's unit holds B; inside it, B's unit pointing back at A stays plain
    const a = makeSystem('A', []);
    const b = makeSystem('B', [makeUnit('to-a', a)]);
    a.s1.push(makeUnit('to-b', b));
    const [ga] = layoutUnits(a, Infinity);
    expect(ga.fill!.child).toBe(b);
    expect(ga.fill!.units[0].fill).toBeUndefined();

    expect(() => makeRenderer({ system: a, recursive: true })).not.toThrow();
  });
});

describe('enclosingCircle()', () => {
  it('returns the diameter circle for two points and the circumcircle for a triangle', () => {
    const two = enclosingCircle([
      { x: 0, y: 0 },
      { x: 10, y: 0 },
    ]);
    expect(two.x).toBeCloseTo(5, 9);
    expect(two.r).toBeCloseTo(5, 9);
    const h = Math.sqrt(3) * 5;
    const tri = enclosingCircle([
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 5, y: h },
    ]);
    expect(tri.r).toBeCloseTo(10 / Math.sqrt(3), 9);
  });

  it('encloses every point of a larger set', () => {
    const pts = Array.from({ length: 200 }, (_, k) => ({
      x: Math.sin(k * 12.9898) * 50,
      y: Math.cos(k * 78.233) * 120,
    }));
    const c = enclosingCircle(pts);
    for (const p of pts) expect(Math.hypot(p.x - c.x, p.y - c.y)).toBeLessThanOrEqual(c.r + 1e-6);
  });
});

// ============================================================================
// Holon windows — child units in the op circle, child metasystem in the frame
// ============================================================================

/** An empty view for a filled glyph, like renderUnitsLayer creates it. */
function makeView(
  g: UnitGlyph,
  world = IDENTITY,
  emit: (e: VsmEvent) => void = vi.fn(),
  step = { index: 0, unit: makeUnit('holon') }
): HolonView {
  const parent = { add: vi.fn() } as unknown as Konva.Container;
  return {
    glyph: g,
    world,
    step,
    emit,
    ops: createOpsWindow(parent, g.fill!),
    meta: createMetaWindow(parent, g.fill!),
    built: false,
    shown: true,
    children: [],
  };
}

describe('holon windows: createOpsWindow() / createMetaWindow() / buildHolon()', () => {
  const opts = { channels: ALL_CHANNELS, colors: COLORS };

  it('op window: carries the ops transform + circle clip', () => {
    const [g] = layoutUnits(makeChain(3), 3);
    const parent = { add: vi.fn() };
    createOpsWindow(parent as unknown as Konva.Container, g.fill!);
    const win = registry.groups.find((gr) => gr.opts?.name === 'holon-ops');
    expect(parent.add).toHaveBeenCalledTimes(1);
    expect(win!.opts).toMatchObject({
      x: g.fill!.ops.x,
      y: g.fill!.ops.y,
      rotation: 0,
      scaleX: g.fill!.ops.scale,
      offsetX: g.fill!.ops.offsetX,
      offsetY: g.fill!.ops.offsetY,
    });
    // interactive: the child units inside receive clicks
    expect(win!.opts?.listening).not.toBe(false);
    expect(typeof win!.opts?.clipFunc).toBe('function');
    expect(registry.shapes).toBe(0); // empty until built
  });

  it('frame window: carries the meta transform, clipped to the S5/S4/S3 bars', () => {
    const [g] = layoutUnits(makeChain(3), 3);
    createMetaWindow({ add: vi.fn() } as unknown as Konva.Container, g.fill!);
    const win = registry.groups.find((gr) => gr.opts?.name === 'holon-meta');
    expect(win!.opts).toMatchObject({
      x: g.mgmt.x,
      y: g.mgmt.y,
      rotation: HOLON_ROTATION,
      scaleX: HOLON_META_SCALE,
      clipX: S5.x,
      clipY: S5.y,
      clipWidth: S5.width,
      clipHeight: S3.y + S3.height - S5.y,
    });
    // interactive: the child S5/S4/S3 bars inside receive clicks
    expect(win!.opts?.listening).not.toBe(false);
  });

  it('eager build draws the whole subtree; lazy build only one level and registers child views', () => {
    const [g] = layoutUnits(makeChain(3), 3);
    const eager = makeView(g);
    buildHolon(eager, opts, false);
    expect(eager.built).toBe(true);
    // child unit + grandchild + great-grandchild (all levels below the holon)
    expect(registry.circles.filter((c) => c.name === 's1-op-0').length).toBe(3);
    expect(eager.children).toEqual([]);

    registry.circles.length = 0;
    const lazy = makeView(g);
    buildHolon(lazy, opts, true);
    expect(registry.circles.filter((c) => c.name === 's1-op-0').length).toBe(1);
    expect(lazy.children.length).toBe(1);
    expect(lazy.children[0].built).toBe(false);
    // the child view knows where its diagram sits in top-level coordinates
    expect(lazy.children[0].world).toEqual(composeSimilarity(IDENTITY, g.fill!.ops));
  });

  it('op window: only channel c inside the circle, no environment layer', () => {
    const [g] = layoutUnits(makeChain(3), 1);
    buildHolon(makeView(g), { channels: { ...ALL_CHANNELS, g: true }, colors: COLORS }, false);
    const channelGroups = registry.groups.filter((gr) => typeof gr.opts?.visible === 'boolean');
    expect(channelGroups.map((gr) => gr.opts?.visible)).toEqual([
      false,
      false,
      true,
      false,
      false,
      false,
      false,
    ]);
    expect(
      registry.groups.some((gr) => gr.opts?.name === 'futureEnv' || gr.opts?.opacity === 0.85)
    ).toBe(false);
  });
});

// ============================================================================
// Level of detail — device-pixel threshold + viewport culling
// ============================================================================

const vp = (over: Partial<Viewport> = {}): Viewport => ({
  zoom: 1,
  x: 0,
  y: 0,
  width: 900,
  height: 1100,
  pixelRatio: 1,
  ...over,
});

describe('composeSimilarity()', () => {
  it('maps a point like applying inner, then outer', () => {
    const a = { x: 10, y: -4, rotation: 30, scale: 0.5, offsetX: 3, offsetY: 7 };
    const b = { x: -2, y: 8, rotation: 15, scale: 0.25, offsetX: 100, offsetY: 50 };
    const c = composeSimilarity(a, b);
    for (const p of [
      { x: 0, y: 0 },
      { x: 490, y: 380 },
      { x: -13, y: 77 },
    ]) {
      const want = applySimilarity(a, applySimilarity(b, p));
      const got = applySimilarity(c, p);
      expect(got.x).toBeCloseTo(want.x, 9);
      expect(got.y).toBeCloseTo(want.y, 9);
    }
  });
});

describe('holonDetail() — pure level-of-detail rule', () => {
  const [g] = layoutUnits(makeChain(2), 2);

  it('shows a large on-screen holon, hides a small one, drops a tiny one', () => {
    expect(holonDetail(g, IDENTITY, vp())).toBe('show'); // r = 44 device px
    const hideZoom = (HOLON_LOD_MIN_PX * 0.75) / HOLON_OPS_R;
    expect(holonDetail(g, IDENTITY, vp({ zoom: hideZoom }))).toBe('hide');
    const dropZoom = (HOLON_LOD_MIN_PX * 0.4) / HOLON_OPS_R;
    expect(holonDetail(g, IDENTITY, vp({ zoom: dropZoom }))).toBe('drop');
  });

  it('measures size in device pixels: a 3× screen shows what a 1× screen hides', () => {
    const zoom = (HOLON_LOD_MIN_PX * 0.75) / HOLON_OPS_R; // 7.5 device px at 1×
    expect(holonRadiusPx(g, IDENTITY, vp({ zoom, pixelRatio: 1 }))).toBeCloseTo(
      HOLON_LOD_MIN_PX * 0.75,
      9
    );
    expect(holonDetail(g, IDENTITY, vp({ zoom, pixelRatio: 1 }))).toBe('hide');
    expect(holonDetail(g, IDENTITY, vp({ zoom, pixelRatio: 3 }))).toBe('show');
  });

  it('hides a large holon that is off-screen (beyond the viewport margin)', () => {
    expect(holonOnScreen(g, IDENTITY, vp())).toBe(true);
    expect(holonDetail(g, IDENTITY, vp({ x: -5000 }))).toBe('hide');
    expect(holonDetail(g, IDENTITY, vp({ y: 9000 }))).toBe('hide');
    // within the margin it is still built, so panning reveals no empty holons
    expect(holonOnScreen(g, IDENTITY, vp({ x: -g.op.x - 100 }))).toBe(true);
  });

  it('nested holons are measured through their world transform', () => {
    const child = g.fill!.units[0];
    const world = composeSimilarity(IDENTITY, g.fill!.ops);
    expect(holonRadiusPx(child, world, vp())).toBeCloseTo(HOLON_OPS_R * g.fill!.ops.scale, 9);
  });
});

describe('updateHolonDetail() — lazy build, hide, free', () => {
  const opts = { channels: ALL_CHANNELS, colors: COLORS };
  const collect = (depth: number) => {
    const views: HolonView[] = [];
    renderUnitsLayer(
      mockLayer(),
      makeChain(depth),
      vi.fn(),
      COLORS,
      { depth, channels: ALL_CHANNELS },
      undefined,
      { views, world: IDENTITY }
    );
    return views;
  };

  it('with a collector, renderUnitsLayer leaves interiors empty and registers the holons', () => {
    const views = collect(6);
    expect(views.length).toBe(1);
    expect(views[0].built).toBe(false);
    expect(registry.circles.filter((c) => c.name === 's1-op-0').length).toBe(1); // top unit only
  });

  it('builds only the levels that are large enough, deeper ones as you zoom in', () => {
    const views = collect(12);
    const builtLevels = (vs: HolonView[]): number =>
      vs.length && vs[0].built && vs[0].shown ? 1 + builtLevels(vs[0].children) : 0;
    expect(updateHolonDetail(views, vp(), opts)).toBe(true);
    const at1 = builtLevels(views);
    expect(at1).toBeGreaterThan(0);
    expect(at1).toBeLessThan(12);
    expect(updateHolonDetail(views, vp(), opts)).toBe(false); // nothing to do the second time

    // zoom 50× onto the holon: more levels become large enough
    const c = views[0].glyph.op;
    updateHolonDetail(views, vp({ zoom: 50, x: 450 - c.x * 50, y: 550 - c.y * 50 }), opts);
    expect(builtLevels(views)).toBeGreaterThan(at1);
  });

  it('hides interiors that leave the viewport and frees the ones that become tiny', () => {
    const views = collect(3);
    updateHolonDetail(views, vp(), opts);
    const ops = views[0].ops as unknown as { visible: ReturnType<typeof vi.fn> };
    const destroy = views[0].ops as unknown as { destroyChildren: ReturnType<typeof vi.fn> };

    updateHolonDetail(views, vp({ x: -5000 }), opts);
    expect(views[0].shown).toBe(false);
    expect(views[0].built).toBe(true); // kept for when it comes back
    expect(ops.visible).toHaveBeenLastCalledWith(false);

    updateHolonDetail(views, vp(), opts);
    expect(views[0].shown).toBe(true);
    expect(ops.visible).toHaveBeenLastCalledWith(true);

    updateHolonDetail(views, vp({ zoom: 0.05 }), opts);
    expect(views[0].built).toBe(false);
    expect(views[0].children).toEqual([]);
    expect(destroy.destroyChildren).toHaveBeenCalled();
  });
});

describe('VsmRenderer — level of detail in recursive mode', () => {
  const opCircles = () => registry.circles.filter((c) => c.name === 's1-op-0').length;

  it('builds interiors for the viewport and more of them after zooming in', () => {
    makeRenderer({ system: makeChain(12), recursive: true, recursionDepth: 12 });
    const atFit = opCircles();
    expect(atFit).toBeGreaterThan(1);
    expect(atFit).toBeLessThan(13); // not the whole 12-level chain
    // wheel-zoom ~17× with the pointer on the top holon
    mockStage.getPointerPosition.mockReturnValue({ x: CIRCLE_X, y: ROW_0 });
    for (let i = 0; i < 30; i++) {
      mockStageHandlers['wheel']({ evt: { deltaY: -100, preventDefault: vi.fn() } });
    }
    expect(mockScale).toBeGreaterThan(15);
    expect(opCircles()).toBeGreaterThan(atFit);
  });

  it('dragging updates the detail and keeps the zoom buttons at the dragged position', () => {
    const renderer = makeRenderer({ system: makeChain(4), recursive: true });
    mockPos = { x: -6000, y: 0 };
    mockStageHandlers['dragmove']?.();
    const opsWin = registry.groups.find((gr) => gr.opts?.name === 'holon-ops');
    expect(opsWin!.visible).toHaveBeenLastCalledWith(false); // dragged off-screen

    mockPos = { x: 120, y: 40 };
    mockStageHandlers['dragend']?.();
    expect(opsWin!.visible).toHaveBeenLastCalledWith(true);
    renderer.zoomIn(1.2);
    const calls = mockStage.position.mock.calls as Array<[{ x: number; y: number }]>;
    expect(calls[calls.length - 1][0]).toEqual({ x: 120, y: 40 });
  });

  it('toggling channel c re-renders holon interiors in recursive mode', () => {
    const renderer = makeRenderer({ system: makeChain(3), recursive: true });
    const before = opCircles();
    renderer.setChannels({ c: false });
    expect(opCircles()).toBeGreaterThan(before); // rebuilt
    const after = opCircles();
    renderer.setChannels({ b: false }); // not drawn inside holons — no rebuild
    expect(opCircles()).toBe(after);
  });
});

// ============================================================================
// renderUnitsLayer with recursion
// ============================================================================

describe('renderUnitsLayer() with recursion', () => {
  it('renders a plain unit identically with and without recursion', () => {
    renderUnitsLayer(mockLayer(), makeSystem('plain', [makeUnit('a')]), vi.fn(), COLORS);
    const without = { shapes: registry.shapes, groups: registry.groups.length };
    registry.shapes = 0;
    registry.groups.length = 0;
    renderUnitsLayer(mockLayer(), makeSystem('plain', [makeUnit('a')]), vi.fn(), COLORS, {
      depth: 10,
      channels: ALL_CHANNELS,
    });
    expect(registry.shapes).toBe(without.shapes);
    expect(registry.groups.length).toBe(without.groups);
  });

  it('holon without recursion gets the [+] marker and label; with recursion it gets the child system instead', () => {
    renderUnitsLayer(mockLayer(), makeChain(2), vi.fn());
    const without = { shapes: registry.shapes, groups: registry.groups.length };
    registry.shapes = 0;
    registry.groups.length = 0;
    renderUnitsLayer(mockLayer(), makeChain(2), vi.fn(), COLORS, {
      depth: 10,
      channels: ALL_CHANNELS,
    });
    expect(registry.shapes).toBeGreaterThan(without.shapes);
    expect(registry.groups.length).toBeGreaterThan(without.groups);
  });

  it('depth 0 renders no fill (same as no recursion)', () => {
    renderUnitsLayer(mockLayer(), makeChain(2), vi.fn());
    const without = { shapes: registry.shapes, groups: registry.groups.length };
    registry.shapes = 0;
    registry.groups.length = 0;
    renderUnitsLayer(mockLayer(), makeChain(2), vi.fn(), COLORS, {
      depth: 0,
      channels: ALL_CHANNELS,
    });
    expect(registry.shapes).toBe(without.shapes);
    expect(registry.groups.length).toBe(without.groups);
  });

  it('deeper depth renders more recursion levels (depth 10 on a 12-chain > depth 3)', () => {
    renderUnitsLayer(mockLayer(), makeChain(12), vi.fn(), COLORS, {
      depth: 3,
      channels: ALL_CHANNELS,
    });
    const at3 = { shapes: registry.shapes, groups: registry.groups.length };
    registry.shapes = 0;
    registry.groups.length = 0;
    renderUnitsLayer(mockLayer(), makeChain(12), vi.fn(), COLORS, {
      depth: 10,
      channels: ALL_CHANNELS,
    });
    expect(registry.shapes).toBeGreaterThan(at3.shapes);
    expect(registry.groups.length).toBeGreaterThan(at3.groups);
  });

  it('draws a filled holon from its glyph: enlarged circle, rotated frame on the axis', () => {
    const system = makeChain(2);
    renderUnitsLayer(mockLayer(), system, vi.fn(), COLORS, { depth: 5, channels: ALL_CHANNELS });
    const [g] = layoutUnits(system, 5);
    const op = registry.circles.find((c) => c.name === 's1-op-0');
    expect(op).toMatchObject({ x: CIRCLE_X, y: ROW_0, radius: HOLON_OPS_R });
    // the holon's own frame is drawn before its interior (whose child unit
    // also has an s1-mgmt-0)
    const frame = registry.rects.find((r) => r.name === 's1-mgmt-0');
    expect(frame).toMatchObject({
      x: g.mgmt.x,
      y: g.mgmt.y,
      width: HOLON_FRAME_W,
      height: HOLON_FRAME_H,
      offsetX: HOLON_FRAME_W / 2,
      offsetY: HOLON_FRAME_H / 2,
      rotation: HOLON_ROTATION,
      fill: COLORS.white,
    });
    expect(frame!.listening).not.toBe(false); // the frame is clickable like the mgmt square

    // without recursion: the standard one-level circle and upright square
    registry.circles.length = 0;
    registry.rects.length = 0;
    renderUnitsLayer(mockLayer(), system, vi.fn(), COLORS);
    expect(registry.circles.find((c) => c.name === 's1-op-0')).toMatchObject({
      x: CIRCLE_X,
      y: ROW_0,
      radius: CIRCLE_R,
    });
    expect(registry.rects.find((r) => r.name === 's1-mgmt-0')).toMatchObject({
      x: SQ_CX,
      y: ROW_0 - S1_MGMT_DY,
      rotation: 0,
    });
  });
});

// ============================================================================
// Channels, eye-loops and selection follow the glyph geometry
// ============================================================================

describe('glyph-driven attachment points', () => {
  it('audit rung, coordination rung and eye-loops meet the holon outlines', () => {
    const system = makeChain(2);
    const glyphs = layoutUnits(system, 3);
    const g = glyphs[0];
    renderChannelLayer(mockLayer(), system, ALL_CHANNELS, COLORS, glyphs);
    // b: audit rung ends just outside the enlarged op circle
    expect(
      registry.lines.some(
        (l) => l[0] === S3STAR.cx && l[1] === ROW_0 && l[2] === CIRCLE_X - HOLON_OPS_R - 2
      )
    ).toBe(true);
    // f: coordination rung at the frame centre height, from the frame outline
    const fRung = registry.lines.find((l) => l[1] === g.mgmt.y && l[2] === S2.cx);
    expect(fRung).toBeDefined();
    expect(fRung![0]).toBeCloseTo(g.mgmt.x + boxHalfWidthAtCentre(g.mgmt) + 2, 9);

    // eye-loops start at the enlarged circle's outline (upper arc: `M x y-11 …`)
    renderEnvironmentLayer(mockLayer(), system, vi.fn(), COLORS, glyphs);
    const eyeStart = registry.paths
      .map((data) => data.trim().split(/\s+/))
      .find((t) => t[0] === 'M' && Number(t[2]) === ROW_0 - 11 && Number(t[1]) > 400);
    expect(eyeStart).toBeDefined();
    const eyeX = Number(eyeStart![1]);
    expect(eyeX).toBeLessThan(CIRCLE_X - Math.sqrt(HOLON_OPS_R ** 2 - 11 ** 2));
    expect(eyeX).toBeGreaterThan(CIRCLE_X - HOLON_OPS_R - 8);
  });

  it('plain units keep the one-level attachment points', () => {
    const system = makeSystem('p', [makeUnit('a')]);
    renderChannelLayer(mockLayer(), system, ALL_CHANNELS, COLORS);
    expect(registry.lines.some((l) => l[2] === 463 && l[1] === ROW_0)).toBe(true);
    expect(registry.lines.some((l) => l[0] === 621 && l[2] === S2.cx)).toBe(true);
  });

  it('clicking a filled holon highlights the drawn glyph (enlarged circle + rotated frame)', () => {
    makeRenderer({ system: makeChain(2), recursive: true });
    registry.circles.length = 0;
    registry.rects.length = 0;
    const unitGroup = registry.groups.find((gr) => gr.opts?.name === 'unit-0');
    unitGroup!.fire('click');
    const selCircle = registry.circles.find((c) => Array.isArray(c.dash));
    const selRect = registry.rects.find((r) => Array.isArray(r.dash));
    expect(selCircle).toMatchObject({ x: CIRCLE_X, y: ROW_0, radius: HOLON_OPS_R + 3 });
    const [g] = layoutUnits(makeChain(2), DEFAULT_RECURSION_DEPTH);
    expect(selRect).toMatchObject({ x: g.mgmt.x, y: g.mgmt.y, rotation: HOLON_ROTATION });
    expect(selRect!.width as number).toBeCloseTo(HOLON_FRAME_W + 6, 9);
  });

  it('without recursion the highlight keeps the one-level circle and square', () => {
    makeRenderer({ system: makeChain(2) });
    registry.circles.length = 0;
    registry.rects.length = 0;
    registry.groups.find((gr) => gr.opts?.name === 'unit-0')!.fire('click');
    expect(registry.circles.find((c) => Array.isArray(c.dash))).toMatchObject({
      radius: CIRCLE_R + 3,
    });
    expect(registry.rects.find((r) => Array.isArray(r.dash))).toMatchObject({
      x: SQ_CX,
      y: ROW_0 - S1_MGMT_DY,
      width: SQ_W + 6,
      rotation: 0,
    });
  });
});

// ============================================================================
// VsmRenderer API — recursive option + setters
// ============================================================================

describe('VsmRenderer recursive mode API', () => {
  it('accepts recursive / recursionDepth / infiniteZoom at construction', () => {
    expect(() =>
      makeRenderer({ recursive: true, recursionDepth: 12, infiniteZoom: true })
    ).not.toThrow();
  });

  it('DEFAULT_RECURSION_DEPTH is Infinity (the whole tree; cost follows what is visible)', () => {
    expect(DEFAULT_RECURSION_DEPTH).toBe(Infinity);
  });

  it('setRecursive(true) re-renders and emits no event', () => {
    const onEvent = vi.fn();
    const renderer = makeRenderer({ onEvent });
    onEvent.mockClear();
    mockStage.batchDraw.mockClear();
    renderer.setRecursive(true);
    expect(mockStage.batchDraw).toHaveBeenCalled();
    expect(onEvent).not.toHaveBeenCalled();
  });

  it('setRecursive can toggle on and off repeatedly', () => {
    const renderer = makeRenderer();
    renderer.setRecursive(true);
    renderer.setRecursive(false);
    renderer.setRecursive(true);
  });

  it('setRecursive renders holon minis without throwing on a deep chain', () => {
    const renderer = makeRenderer({ system: makeChain(12), recursive: true, recursionDepth: 10 });
    expect(() => renderer.setRecursive(false)).not.toThrow();
    expect(() => renderer.setRecursive(true)).not.toThrow();
  });

  it('setRecursionDepth accepts numbers and Infinity, re-renders, emits nothing', () => {
    const onEvent = vi.fn();
    const renderer = makeRenderer({ onEvent, system: makeChain(12) });
    onEvent.mockClear();
    mockStage.batchDraw.mockClear();
    renderer.setRecursionDepth(5);
    expect(mockStage.batchDraw).toHaveBeenCalled();
    renderer.setRecursionDepth(Infinity);
    expect(onEvent).not.toHaveBeenCalled();
  });

  it('drill-down still works while recursive mode is on', () => {
    const onEvent = vi.fn();
    makeRenderer({ onEvent, system: makeChain(3), recursive: true });
    onEvent.mockClear();
    // For a 1-unit system the top-level unit group is at index 23:
    // 0-6 initial channel groups, 7 futureBlob, 8 envGroup, 9 envBlobGroup-0,
    // 10 eyeGroup, 11-17 channel groups a-g, 18-22 metasystem groups, 23 unit-0
    // (the miniature's groups are created after, during the fill)
    registry.groups[23].fire('dblclick', { cancelBubble: false });
    expect(onEvent).toHaveBeenCalledWith(expect.objectContaining({ type: 'drillDown', index: 0 }));
  });
});

// ============================================================================
// Infinite zoom — incl. auto-enable via recursive mode
// ============================================================================

describe('infinite zoom', () => {
  it('default: zoomIn is clamped to MAX_ZOOM', () => {
    const renderer = makeRenderer();
    for (let i = 0; i < 20; i++) renderer.zoomIn(2);
    expect(lastScaleX()).toBe(MAX_ZOOM);
  });

  it('default: zoomOut is clamped to MIN_ZOOM', () => {
    const renderer = makeRenderer();
    for (let i = 0; i < 30; i++) renderer.zoomOut(2);
    expect(lastScaleX()).toBe(MIN_ZOOM);
  });

  it('infiniteZoom option: zoomIn goes far beyond MAX_ZOOM (up to MAX_INF_ZOOM)', () => {
    const renderer = makeRenderer({ infiniteZoom: true });
    for (let i = 0; i < 20; i++) renderer.zoomIn(2); // 2^20 ≈ 1e6
    expect(lastScaleX()).toBeGreaterThan(MAX_ZOOM);
    expect(lastScaleX()).toBeLessThanOrEqual(MAX_INF_ZOOM);
  });

  it('infiniteZoom option: zoomOut goes far below MIN_ZOOM (down to MIN_INF_ZOOM)', () => {
    const renderer = makeRenderer({ infiniteZoom: true });
    for (let i = 0; i < 40; i++) renderer.zoomOut(2); // 2^-40, clamped at MIN_INF_ZOOM
    expect(lastScaleX()).toBeLessThan(MIN_ZOOM);
    expect(lastScaleX()).toBe(MIN_INF_ZOOM);
  });

  it('recursive mode auto-enables infinite zoom (constructor option)', () => {
    const renderer = makeRenderer({ recursive: true });
    for (let i = 0; i < 20; i++) renderer.zoomIn(2);
    expect(lastScaleX()).toBeGreaterThan(MAX_ZOOM);
  });

  it('setRecursive(true) auto-enables infinite zoom at runtime; setRecursive(false) restores the clamp', () => {
    const renderer = makeRenderer();
    renderer.setRecursive(true);
    for (let i = 0; i < 20; i++) renderer.zoomIn(2);
    expect(lastScaleX()).toBeGreaterThan(MAX_ZOOM);

    renderer.setRecursive(false);
    expect(lastScaleX()).toBeLessThanOrEqual(MAX_ZOOM);
  });

  it('explicit infiniteZoom: false wins over the recursive-mode default', () => {
    const renderer = makeRenderer({ recursive: true, infiniteZoom: false });
    for (let i = 0; i < 20; i++) renderer.zoomIn(2);
    expect(lastScaleX()).toBe(MAX_ZOOM);
  });

  it('explicit setInfiniteZoom(true) survives setRecursive(false)', () => {
    const renderer = makeRenderer();
    renderer.setInfiniteZoom(true);
    renderer.setRecursive(true);
    renderer.setRecursive(false);
    for (let i = 0; i < 20; i++) renderer.zoomIn(2);
    expect(lastScaleX()).toBeGreaterThan(MAX_ZOOM);
  });

  it('setInfiniteZoom(true) at runtime enables unbounded zoom; turning it off clamps back', () => {
    const renderer = makeRenderer();
    renderer.setInfiniteZoom(true);
    for (let i = 0; i < 20; i++) renderer.zoomIn(2);
    expect(lastScaleX()).toBeGreaterThan(MAX_ZOOM);

    renderer.setInfiniteZoom(false);
    expect(lastScaleX()).toBeLessThanOrEqual(MAX_ZOOM);
  });

  it('wheel zoom beyond MAX_ZOOM when infiniteZoom is on', () => {
    makeRenderer({ infiniteZoom: true });
    mockScale = MAX_ZOOM * 0.99;
    mockStage.scale.mockClear();
    const wheel = mockStageHandlers['wheel'];
    wheel({ evt: { preventDefault: vi.fn(), deltaY: -100 } });
    expect(lastScaleX()).toBeGreaterThan(MAX_ZOOM);
  });

  it('wheel zoom is blocked beyond MAX_ZOOM by default', () => {
    makeRenderer();
    mockScale = MAX_ZOOM * 0.99;
    mockStage.scale.mockClear();
    const wheel = mockStageHandlers['wheel'];
    wheel({ evt: { preventDefault: vi.fn(), deltaY: -100 } });
    expect(mockStage.scale).not.toHaveBeenCalled();
  });

  it('wheel zoom below MIN_ZOOM when infiniteZoom is on', () => {
    makeRenderer({ infiniteZoom: true });
    mockScale = MIN_ZOOM * 1.01;
    mockStage.scale.mockClear();
    const wheel = mockStageHandlers['wheel'];
    wheel({ evt: { preventDefault: vi.fn(), deltaY: 100 } });
    expect(lastScaleX()).toBeLessThan(MIN_ZOOM);
  });

  it('wheel zoom composes with the zoomIn button (internal zoom state stays in sync)', () => {
    const renderer = makeRenderer({ infiniteZoom: true });
    const wheel = mockStageHandlers['wheel'];
    wheel({ evt: { preventDefault: vi.fn(), deltaY: -100 } }); // 1 → e^0.2
    expect(lastScaleX()).toBeCloseTo(Math.exp(0.2), 9);
    renderer.zoomIn(2); // must continue from e^0.2, not reset to 1
    expect(lastScaleX()).toBeCloseTo(2 * Math.exp(0.2), 9);
  });

  it('setInfiniteZoom emits no event', () => {
    const onEvent = vi.fn();
    const renderer = makeRenderer({ onEvent });
    onEvent.mockClear();
    renderer.setInfiniteZoom(true);
    renderer.setInfiniteZoom(false);
    expect(onEvent).not.toHaveBeenCalled();
  });
});

// ============================================================================
// Clicks inside filled holons — every level is interactive (holonPath)
// ============================================================================

describe('clicks inside filled holons (holonPath)', () => {
  const opts = { channels: ALL_CHANNELS, colors: COLORS };
  /** `unit-0` groups in creation order: top level first, then deeper levels as built. */
  const unitGroups = () => registry.groups.filter((gr) => gr.opts?.name === 'unit-0');
  const META = ['s5', 's4', 's3'] as const;

  it('withHolonStep() prepends the holon to the event path', () => {
    const a = { index: 1, unit: makeUnit('a') };
    const b = { index: 0, unit: makeUnit('b') };
    const unit = makeUnit('x');
    expect(withHolonStep({ type: 'click:s1', index: 2, unit }, b)).toEqual({
      type: 'click:s1',
      index: 2,
      unit,
      holonPath: [b],
    });
    expect(withHolonStep(withHolonStep({ type: 'click:s5', id: 's5' }, b), a)).toEqual({
      type: 'click:s5',
      id: 's5',
      holonPath: [a, b],
    });
  });

  it('placeHolonPath() follows filled holons and composes their op windows', () => {
    const glyphs = layoutUnits(makeChain(3), 3);
    const placed = placeHolonPath(glyphs, [0, 0])!;
    expect(placed.length).toBe(2);
    expect(placed[0].glyph).toBe(glyphs[0]);
    expect(placed[0].world).toEqual(IDENTITY);
    expect(placed[1].glyph).toBe(glyphs[0].fill!.units[0]);
    expect(placed[1].world).toEqual(composeSimilarity(IDENTITY, glyphs[0].fill!.ops));
    expect(placeHolonPath(glyphs, [])).toEqual([]);
    // not drawn as nested holons: beyond the depth, a plain unit, no such unit
    expect(placeHolonPath(layoutUnits(makeChain(3), 1), [0, 0])).toBeNull();
    expect(placeHolonPath(layoutUnits(makeChain(0), 3), [0])).toBeNull();
    expect(placeHolonPath(glyphs, [1])).toBeNull();
  });

  it('a unit at any depth emits click:s1 with the path of holons down to it, and stops the click there', () => {
    const emit = vi.fn();
    const system = makeChain(3);
    const [g] = layoutUnits(system, 3);
    const top = { index: 0, unit: system.s1[0] };
    buildHolon(makeView(g, IDENTITY, emit, top), opts, false); // eager: the whole subtree
    const u1 = system.s1[0].children!.s1[0];
    const u2 = u1.children!.s1[0];
    const u3 = u2.children!.s1[0];
    const [l1, l2, l3] = unitGroups();

    const evt = { cancelBubble: false };
    l3.fire('click', evt);
    // the holon units around it must not report the click as their own
    expect(evt.cancelBubble).toBe(true);
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenLastCalledWith({
      type: 'click:s1',
      index: 0,
      unit: u3,
      holonPath: [top, { index: 0, unit: u1 }, { index: 0, unit: u2 }],
    });

    l1.fire('click', { cancelBubble: false });
    expect(emit).toHaveBeenLastCalledWith({
      type: 'click:s1',
      index: 0,
      unit: u1,
      holonPath: [top],
    });
    l2.fire('dblclick', { cancelBubble: false });
    expect(emit).toHaveBeenCalledWith({
      type: 'dblclick:s1',
      index: 0,
      unit: u2,
      holonPath: [top, { index: 0, unit: u1 }],
    });
  });

  it('lazily built levels compose the same path', () => {
    const emit = vi.fn();
    const system = makeChain(3);
    const [g] = layoutUnits(system, 3);
    const view = makeView(g, IDENTITY, emit, { index: 0, unit: system.s1[0] });
    buildHolon(view, opts, true);
    buildHolon(view.children[0], opts, true); // as updateHolonDetail does on zoom-in
    const [, l2] = unitGroups();
    l2.fire('click', { cancelBubble: false });
    const e = emit.mock.calls.at(-1)![0] as Extract<VsmEvent, { type: 'click:s1' }>;
    expect(e.unit.id).toBe('u-1');
    expect(e.holonPath!.map((s) => s.unit.id)).toEqual(['u-3', 'u-2']);
  });

  it('the child S5 / S4 / S3 bars in the frame emit the child ids with the path', () => {
    const emit = vi.fn();
    const system = makeChain(1);
    const [g] = layoutUnits(system, 1);
    const top = { index: 0, unit: system.s1[0] };
    buildHolon(makeView(g, IDENTITY, emit, top), opts, false);
    const child = system.s1[0].children!;
    for (const key of META) {
      const bar = registry.groups.find((gr) => gr.opts?.name === `meta-${key}`)!;
      const evt = { cancelBubble: false };
      bar.fire('click', evt);
      expect(evt.cancelBubble).toBe(true);
      expect(emit).toHaveBeenLastCalledWith({
        type: `click:${key}`,
        id: child.metasystem[key].id,
        holonPath: [top],
      });
      bar.fire('dblclick', { cancelBubble: false });
      expect(emit).toHaveBeenLastCalledWith({
        type: `dblclick:${key}`,
        id: child.metasystem[key].id,
        holonPath: [top],
      });
    }
  });

  it('the S3* ▽ / S2 △ markers of a filled holon address the child S3* / S2', () => {
    const onEvent = vi.fn();
    const system = makeChain(2);
    makeRenderer({ system, recursive: true, onEvent });
    const child = system.s1[0].children!;
    for (const key of ['s3star', 's2'] as const) {
      // first one created is the top-level holon's marker
      const marker = registry.lineShapes.find((l) => l.opts.name === `holon-${key}-0`)!;
      const evt = { cancelBubble: false };
      marker.fire('click', evt);
      expect(evt.cancelBubble).toBe(true); // not a click on the holon unit
      expect(onEvent).toHaveBeenLastCalledWith({
        type: `click:${key}`,
        id: child.metasystem[key].id,
        holonPath: [{ index: 0, unit: system.s1[0] }],
      });
    }
  });

  it('top-level events stay as before: no holonPath', () => {
    const onEvent = vi.fn();
    const system = makeChain(2);
    makeRenderer({ system, recursive: true, onEvent });
    unitGroups()[0].fire('click', { cancelBubble: false });
    registry.groups.find((gr) => gr.opts?.name === 'meta-s5')!.fire('click', {});
    expect(onEvent).toHaveBeenCalledWith({ type: 'click:s1', index: 0, unit: system.s1[0] });
    expect(onEvent).toHaveBeenLastCalledWith({ type: 'click:s5', id: system.metasystem.s5.id });
  });

  it('a nested unit is highlighted in its window coordinates, with a constant-width outline', () => {
    const system = makeChain(2);
    makeRenderer({ system, recursive: true });
    const [, l1] = unitGroups();
    expect(l1).toBeDefined(); // level 1 is built at the default view
    registry.circles.length = 0;
    const before = registry.groups.length;
    l1.fire('click', { cancelBubble: false });

    const [g] = layoutUnits(system, DEFAULT_RECURSION_DEPTH);
    const child = g.fill!.units[0];
    const selGroup = registry.groups.slice(before)[0];
    expect(selGroup.opts).toMatchObject({
      ...groupTransform(composeSimilarity(IDENTITY, g.fill!.ops)),
      listening: false,
    });
    expect(registry.circles.find((c) => Array.isArray(c.dash))).toMatchObject({
      x: child.op.x,
      y: child.op.y,
      radius: child.op.r + 3,
      strokeScaleEnabled: false,
    });
  });

  it('a nested S5 bar is highlighted in the frame window, a marker next to its holon', () => {
    const system = makeChain(2);
    makeRenderer({ system, recursive: true });
    const [g] = layoutUnits(system, DEFAULT_RECURSION_DEPTH);

    const nestedS5 = registry.groups.filter((gr) => gr.opts?.name === 'meta-s5')[1];
    registry.rects.length = 0;
    let before = registry.groups.length;
    nestedS5.fire('click', { cancelBubble: false });
    expect(registry.groups.slice(before)[0].opts).toMatchObject(
      groupTransform(composeSimilarity(IDENTITY, g.fill!.meta))
    );
    expect(registry.rects.find((r) => Array.isArray(r.dash))).toMatchObject({
      x: S5.x - 3,
      y: S5.y - 3,
      width: S5.width + 6,
      height: S5.height + 6,
    });

    // the top holon's S3* marker: outlined where it is drawn, in the top diagram
    const marker = registry.lineShapes.find((l) => l.opts.name === 'holon-s3star-0')!;
    before = registry.groups.length;
    const linesBefore = registry.lineShapes.length;
    marker.fire('click', { cancelBubble: false });
    expect(registry.groups.slice(before)[0].opts).toMatchObject(groupTransform(IDENTITY));
    const outline = registry.lineShapes.slice(linesBefore).find((l) => Array.isArray(l.opts.dash));
    expect(outline!.opts).toMatchObject({
      points: g.s3star!.flatMap((p) => [p.x, p.y]),
      closed: true,
      strokeScaleEnabled: false,
    });
  });

  it('hover inside a window reaches the real layer through the shim', () => {
    makeRenderer({ system: makeChain(2), recursive: true });
    const opsWin = registry.groups.find((gr) => gr.opts?.name === 'holon-ops')! as unknown as {
      getLayer: () => { batchDraw: () => void };
    };
    const batchDraw = vi.fn();
    opsWin.getLayer = () => ({ batchDraw });
    const [, l1] = unitGroups();
    expect(() => {
      l1.fire('mouseenter');
      l1.fire('mouseleave');
    }).not.toThrow();
    expect(batchDraw).toHaveBeenCalledTimes(2);
  });
});

describe('drillOnDoubleClick', () => {
  const unitGroups = () => registry.groups.filter((gr) => gr.opts?.name === 'unit-0');

  it('false: double-clicking a holon emits dblclick:s1 and stays on the system', () => {
    const onEvent = vi.fn();
    const system = makeChain(2);
    const renderer = makeRenderer({ system, onEvent, drillOnDoubleClick: false });
    onEvent.mockClear();
    const groupsBefore = registry.groups.length;
    unitGroups()[0].fire('dblclick', { cancelBubble: false });
    expect(onEvent).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'dblclick:s1', index: 0 })
    );
    expect(onEvent).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'drillDown' }));
    expect(registry.groups.length).toBe(groupsBefore); // no re-render into the child

    renderer.setDrillOnDoubleClick(true);
    unitGroups()[0].fire('dblclick', { cancelBubble: false });
    expect(onEvent).toHaveBeenCalledWith(expect.objectContaining({ type: 'drillDown', index: 0 }));
  });

  it('drilling into a nested holon pushes every level, so drillUp climbs back one by one', () => {
    const onEvent = vi.fn();
    const system = makeChain(3);
    const renderer = makeRenderer({ system, onEvent, recursive: true });
    const [, l1] = unitGroups(); // u-2: a holon nested in u-3
    onEvent.mockClear();
    l1.fire('dblclick', { cancelBubble: false });
    const drill = onEvent.mock.calls
      .map((c) => c[0] as VsmEvent)
      .find((e): e is Extract<VsmEvent, { type: 'drillDown' }> => e.type === 'drillDown')!;
    expect(drill).toMatchObject({
      index: 0,
      unit: system.s1[0].children!.s1[0],
      holonPath: [{ index: 0, unit: system.s1[0] }],
    });
    expect(drill.path).toEqual([system, system.s1[0].children]);

    renderer.drillUp();
    expect(onEvent).toHaveBeenLastCalledWith({ type: 'drillUp', path: [system] });
  });
});
