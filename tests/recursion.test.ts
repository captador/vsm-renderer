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
import { renderOpsWindow, renderMetaWindow } from '../src/renderers/RecursionRenderer';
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
  ROW_0,
  HOLON_ROTATION,
  HOLON_OPS_R,
  HOLON_META_SCALE,
  HOLON_GAP,
  HOLON_OPS_INSET,
  HOLON_AXIS_D,
  HOLON_FRAME_W,
  HOLON_FRAME_H,
  META_BOX,
  rowY,
  layoutUnits,
  layoutUnit,
  plainGlyph,
  applySimilarity,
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
const mockStageHandlers: Record<string, Function> = {};

// Current mock stage scale — scale() writes it, scaleX() reads it, so the
// wheel handler's internal-state sync (this.zoom = stage.scaleX()) works
let mockScale = 1;

const mockStage = {
  draggable: vi.fn(),
  add: vi.fn(),
  on: vi.fn((event: string, handler: Function) => {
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
    handlers: Map<string, Function[]>;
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
    handlers = new Map<string, Function[]>();
    add = vi.fn();
    visible = vi.fn();
    destroyChildren = vi.fn();
    opts?: Record<string, unknown>;

    on = vi.fn((event: string, cb: Function) => {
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
    constructor(opts?: object) {
      registry.shapes++;
      registry.rects.push((opts ?? {}) as Record<string, unknown>);
    }
  }
  class Circle {
    fill = vi.fn();
    constructor(opts?: object) {
      registry.shapes++;
      registry.circles.push((opts ?? {}) as Record<string, unknown>);
    }
  }
  class Ellipse {
    constructor(_opts?: object) {
      registry.shapes++;
    }
  }
  class Line {
    fill = vi.fn();
    constructor(opts?: { points?: number[] }) {
      registry.shapes++;
      registry.lines.push(opts?.points ?? []);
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
  } = {}
): VsmRenderer {
  return new VsmRenderer({
    container: makeContainer(),
    system: overrides.system ?? makeSystem('root', [makeUnit('u0'), makeUnit('u1')]),
    onEvent: overrides.onEvent,
    recursive: overrides.recursive,
    recursionDepth: overrides.recursionDepth,
    infiniteZoom: overrides.infiniteZoom,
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
  registry.paths.length = 0;
  Object.keys(mockStageHandlers).forEach((k) => delete mockStageHandlers[k]);
  vi.clearAllMocks();
  mockStage.on.mockImplementation((event: string, handler: Function) => {
    for (const e of event.split(' ')) mockStageHandlers[e] = handler;
  });
  mockScale = 1;
  mockStage.scale.mockImplementation((v?: { x: number }) => {
    if (v && typeof v.x === 'number') mockScale = v.x;
  });
  mockStage.scaleX.mockImplementation(() => mockScale);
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

describe('renderOpsWindow() / renderMetaWindow()', () => {
  const opts = { channels: ALL_CHANNELS, colors: COLORS };

  it('op window: carries the ops transform + circle clip and draws the child S1 units', () => {
    const [g] = layoutUnits(makeChain(3), 3);
    const parent = { add: vi.fn() };
    renderOpsWindow(parent as unknown as Konva.Container, g.fill!, opts);
    const win = registry.groups.find((gr) => gr.opts?.name === 'holon-ops');
    expect(win).toBeDefined();
    expect(parent.add).toHaveBeenCalledTimes(1);
    expect(win!.opts).toMatchObject({
      x: g.fill!.ops.x,
      y: g.fill!.ops.y,
      rotation: 0,
      scaleX: g.fill!.ops.scale,
      offsetX: g.fill!.ops.offsetX,
      offsetY: g.fill!.ops.offsetY,
      listening: false,
    });
    expect(typeof win!.opts?.clipFunc).toBe('function');
    // child unit drawn (and, recursively, the grandchild's)
    expect(registry.circles.filter((c) => c.name === 's1-op-0').length).toBe(3);
  });

  it('op window: only channel c inside the circle, no environment layer', () => {
    const [g] = layoutUnits(makeChain(3), 1);
    renderOpsWindow({ add: vi.fn() } as unknown as Konva.Container, g.fill!, {
      channels: { ...ALL_CHANNELS, g: true },
      colors: COLORS,
    });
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

  it('frame window: carries the meta transform, clipped to the S5/S4/S3 bars', () => {
    const [g] = layoutUnits(makeChain(3), 3);
    renderMetaWindow({ add: vi.fn() } as unknown as Konva.Container, g.fill!, opts);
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
      listening: false,
    });
    // metasystem drawn, no units
    expect(registry.shapes).toBeGreaterThan(10);
    expect(registry.circles.some((c) => String(c.name ?? '').startsWith('s1-op'))).toBe(false);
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
    // the op window (child units, drawn first) also has an s1-mgmt-0 — the
    // holon's own frame is drawn after it
    const frame = registry.rects.filter((r) => r.name === 's1-mgmt-0').at(-1);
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

  it('DEFAULT_RECURSION_DEPTH is 10 (at least 10 levels by default)', () => {
    expect(DEFAULT_RECURSION_DEPTH).toBe(10);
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
    wheel({ evt: { preventDefault: vi.fn(), deltaY: -100 } }); // 1 → 1.1
    expect(lastScaleX()).toBeCloseTo(1.1, 9);
    renderer.zoomIn(2); // must continue from 1.1, not reset to 1
    expect(lastScaleX()).toBeCloseTo(2.2, 9);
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
