/**
 * Recursive rendering + infinite zoom — tests
 *
 * Covers:
 * - renderHolonFill()/renderUnitsLayer() filling holons with a miniature of
 *   the child VSM (same layer renderers as the top level, fitted + clipped to
 *   the unit box) in recursive mode, down to `depth` levels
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
import { renderHolonFill, holonMiniGeometry } from '../src/renderers/RecursionRenderer';
import { renderEnvironmentLayer } from '../src/renderers/EnvironmentRenderer';
import type { VsmSystem, VsmEvent, S1Unit, ChannelVisibility } from '../src/types';
import { COLORS } from '../src/utils/palette';
import {
  MAX_ZOOM,
  MIN_ZOOM,
  DEFAULT_RECURSION_DEPTH,
  MAX_INF_ZOOM,
  MIN_INF_ZOOM,
  ENV_LAYER_MIN_DEPTH,
  MINI_FRAME_PAD,
  MINI_FRAME_PAD_X,
  CIRCLE_X,
  CIRCLE_R,
  SQ_CX,
  S1_MGMT_DY,
  S5,
  S3,
  S2,
  S3STAR,
  ROW_0,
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
    constructor(_opts?: object) {
      registry.shapes++;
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
    constructor(_opts?: object) {
      registry.shapes++;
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

/**
 * Expected miniature geometry for a 1-S1-row child (the makeChain fixture),
 * derived from the public layout constants — mirrors holonMiniGeometry().
 * The frame centre sits at circle centre + (SQ_DX, SQ_DY) — the same
 * circle→square diagonal a one-level rendering uses.
 */
function expectedMiniGeom() {
  const sqDx = SQ_CX - CIRCLE_X;
  const sqDy = -S1_MGMT_DY;
  const metaCX = S5.x + S5.width / 2;
  const metaCY = (S5.y + S3.y + S3.height) / 2;
  const fit = Math.hypot(sqDx, sqDy) / Math.hypot(metaCX - CIRCLE_X, metaCY - ROW_0);
  const rotationDeg =
    ((Math.atan2(sqDy, sqDx) - Math.atan2(metaCY - ROW_0, metaCX - CIRCLE_X)) * 180) / Math.PI;
  const metaW = S5.width + 2 * MINI_FRAME_PAD_X;
  const metaH = S3.y + S3.height - S5.y + 2 * MINI_FRAME_PAD;
  const rad = (rotationDeg * Math.PI) / 180;
  const frameW = (metaW * Math.abs(Math.cos(rad)) + metaH * Math.abs(Math.sin(rad))) * fit;
  const opsR = Math.max(CIRCLE_R, frameW / 2);
  return { sqDx, sqDy, metaCX, metaCY, fit, rotationDeg, metaW, metaH, frameW, opsR };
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
// renderHolonFill — miniature of the child VSM inside the holon box
// ============================================================================

describe('renderHolonFill()', () => {
  it('returns false and draws nothing for a non-holon unit', () => {
    const parent = { add: vi.fn() };
    const filled = renderHolonFill(
      parent as unknown as Konva.Container,
      makeUnit('plain'),
      490,
      380,
      {
        depth: 10,
        channels: ALL_CHANNELS,
        colors: COLORS,
      }
    );
    expect(filled).toBe(false);
    expect(registry.shapes).toBe(0);
    expect(registry.groups.length).toBe(0);
  });

  it('returns false and draws nothing when depth is 0, even for a holon', () => {
    const parent = { add: vi.fn() };
    const filled = renderHolonFill(
      parent as unknown as Konva.Container,
      makeUnit('h', makeChain(3)),
      490,
      380,
      { depth: 0, channels: ALL_CHANNELS, colors: COLORS }
    );
    expect(filled).toBe(false);
    expect(registry.shapes).toBe(0);
  });

  it('fills a holon with a full miniature diagram (many shapes + clip/inner groups)', () => {
    const parent = { add: vi.fn() };
    const filled = renderHolonFill(
      parent as unknown as Konva.Container,
      makeUnit('h', makeChain(3)),
      490,
      380,
      { depth: ENV_LAYER_MIN_DEPTH, channels: ALL_CHANNELS, colors: COLORS }
    );
    expect(filled).toBe(true);
    // a whole mini VSM: env blobs, channels, metasystem bars/triangles, units
    expect(registry.shapes).toBeGreaterThan(50);
    expect(registry.groups.length).toBeGreaterThan(10);
  });

  it('positions circle and box like a one-level rendering, box centre exactly on the circle→square diagonal', () => {
    const parent = { add: vi.fn() };
    renderHolonFill(parent as unknown as Konva.Container, makeUnit('h', makeChain(3)), 490, 380, {
      depth: ENV_LAYER_MIN_DEPTH,
      channels: ALL_CHANNELS,
      colors: COLORS,
    });
    const g = expectedMiniGeom();
    // the inner content group carries the computed rotation + fit scale
    const inner = registry.groups.find(
      (gr) => typeof gr.opts?.rotation === 'number' && typeof gr.opts?.scaleX === 'number'
    );
    expect(inner).toBeDefined();
    expect(inner!.opts?.rotation as number).toBeCloseTo(g.rotationDeg, 9);
    expect(inner!.opts?.scaleX as number).toBeCloseTo(g.fit, 9);
    expect(inner!.opts?.scaleX as number).toBeLessThan(1); // fitted so the holon fits the boxes
    expect(g.rotationDeg).toBeGreaterThan(0); // clockwise, acute (≈40–45° depending on row count)
    expect(g.rotationDeg).toBeLessThan(90);
    // the frame (metasystem box) group sits at the mapped metasystem bbox
    // centre, exactly at circle centre + (SQ_DX, SQ_DY) — the one-level
    // circle→square diagonal, i.e. the box centre is aligned with the ops circle
    const frame = registry.groups.find((gr) => gr.opts?.name === 'holon-frame');
    expect(frame).toBeDefined();
    expect(frame!.opts?.x as number).toBeCloseTo(490 + g.sqDx, 9);
    expect(frame!.opts?.y as number).toBeCloseTo(380 + g.sqDy, 9);
    expect(frame!.opts?.rotation as number).toBeCloseTo(g.rotationDeg, 9);
    // mapping the canonical metasystem bbox centre through the mini transform
    // lands exactly on that same diagonal point (the frame group origin)
    const rad = (g.rotationDeg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const mx = 490 + g.fit * ((g.metaCX - CIRCLE_X) * cos - (g.metaCY - ROW_0) * sin);
    const my = 380 + g.fit * ((g.metaCX - CIRCLE_X) * sin + (g.metaCY - ROW_0) * cos);
    expect(mx).toBeCloseTo(490 + g.sqDx, 9);
    expect(my).toBeCloseTo(380 + g.sqDy, 9);
    expect(registry.shapes).toBeGreaterThan(50);
  });

  it('anchors the child ops column on S1 rows only (unmapped env slices do not shift it)', () => {
    const parent = { add: vi.fn() };
    const child = makeChain(1);
    child.environments.push({ id: 'unmapped-slice', s1Id: '' });
    renderHolonFill(parent as unknown as Konva.Container, makeUnit('h', child), 490, 380, {
      depth: 1,
      channels: ALL_CHANNELS,
      colors: COLORS,
    });
    const inner = registry.groups.find(
      (gr) => typeof gr.opts?.rotation === 'number' && typeof gr.opts?.scaleX === 'number'
    );
    // single S1 row → ops anchor is ROW_0, not shifted down by the env slice row
    expect(inner!.opts?.offsetY as number).toBe(ROW_0);
  });

  it('sizes the rotated frame to the S5/S4/S3 bars only (S2/S3* excluded)', () => {
    const parent = { add: vi.fn() };
    renderHolonFill(parent as unknown as Konva.Container, makeUnit('h', makeChain(3)), 490, 380, {
      depth: ENV_LAYER_MIN_DEPTH,
      channels: ALL_CHANNELS,
      colors: COLORS,
    });
    const box = registry.rects.find((r) => r.name === 'holon-box');
    expect(box).toBeDefined();

    // The frame hugs the mapped metasystem bbox (bars + frame padding),
    // fitted by the mini scale — derived here from the public constants.
    const g = expectedMiniGeom();
    expect(box!.width as number).toBeCloseTo(g.metaW * g.fit, 9);
    expect(box!.height as number).toBeCloseTo(g.metaH * g.fit, 9);
    // centred in the frame group (aligned with the ops circle on the diagonal)
    expect(box!.x as number).toBeCloseTo((-g.metaW * g.fit) / 2, 9);
    expect(box!.y as number).toBeCloseTo((-g.metaH * g.fit) / 2, 9);
    // wide enough to show the S3–S4–S5 spine channels: wider than the bars alone
    expect(box!.width as number).toBeGreaterThan(S5.width * g.fit);
    // ...and it is clearly smaller than a frame that would also wrap S2/S3*
    const oldMetaW = S2.cx + 30 - (S3STAR.cx - 30);
    const oldMetaH = S2.botY - S5.y;
    const oldWidth = (oldMetaW + oldMetaH) * Math.SQRT1_2 * g.fit;
    expect(box!.width as number).toBeLessThan(oldWidth * 0.75);
    // solid white background, not translucent
    expect(box!.fill).toBe(COLORS.white);
    expect(box!.opacity ?? 1).toBe(1);
  });

  it('disables env-bound channels (a, g) and eye-loops inside the miniature', () => {
    const parent = { add: vi.fn() };
    const allOn: ChannelVisibility = {
      a: true,
      b: true,
      c: true,
      d: true,
      e: true,
      f: true,
      g: true,
    };
    renderHolonFill(parent as unknown as Konva.Container, makeUnit('h', makeChain(3)), 490, 380, {
      depth: ENV_LAYER_MIN_DEPTH,
      channels: allOn,
      colors: COLORS,
    });
    // channel groups are the groups with a boolean `visible` opt, in order a..g
    // per recursion level; the top miniature's seven come first
    const channelGroups = registry.groups
      .filter((g) => typeof g.opts?.visible === 'boolean')
      .slice(0, 7);
    expect(channelGroups.length).toBe(7);
    expect(channelGroups[0].opts?.visible).toBe(false); // a — env overlaps
    expect(channelGroups[6].opts?.visible).toBe(false); // g — algedonic from env column
    expect(channelGroups[1].opts?.visible).toBe(true); // b stays on
    // eye-loops (the opacity-0.85 group) are skipped inside minis…
    expect(registry.groups.some((g) => g.opts?.opacity === 0.85)).toBe(false);
    // …but still rendered by the top-level environment layer
    registry.groups.length = 0;
    renderEnvironmentLayer(
      { add: vi.fn() } as unknown as Konva.Layer,
      makeChain(1),
      vi.fn(),
      COLORS
    );
    expect(registry.groups.some((g) => g.opts?.opacity === 0.85)).toBe(true);
  });

  it('skips the environment layer below ENV_LAYER_MIN_DEPTH remaining levels', () => {
    const envGroupCount = () =>
      registry.groups.filter(
        (g) => g.opts?.name === 'futureEnv' || /^env-\d+$/.test(String(g.opts?.name ?? ''))
      ).length;
    const parent = { add: vi.fn() };

    // Below the threshold: no env groups at all, at any recursion level
    renderHolonFill(parent as unknown as Konva.Container, makeUnit('h', makeChain(8)), 490, 380, {
      depth: ENV_LAYER_MIN_DEPTH - 1,
      channels: ALL_CHANNELS,
      colors: COLORS,
    });
    expect(envGroupCount()).toBe(0);

    // At the threshold: exactly one level renders env (futureEnv + one env blob)
    registry.groups.length = 0;
    renderHolonFill(parent as unknown as Konva.Container, makeUnit('h', makeChain(8)), 490, 380, {
      depth: ENV_LAYER_MIN_DEPTH,
      channels: ALL_CHANNELS,
      colors: COLORS,
    });
    expect(envGroupCount()).toBe(2);

    // One level deeper: two levels render env
    registry.groups.length = 0;
    renderHolonFill(parent as unknown as Konva.Container, makeUnit('h', makeChain(8)), 490, 380, {
      depth: ENV_LAYER_MIN_DEPTH + 1,
      channels: ALL_CHANNELS,
      colors: COLORS,
    });
    expect(envGroupCount()).toBe(4);
  });

  it('deeper depth renders more recursion levels (depth 10 on a 12-chain > depth 3)', () => {
    const parent = { add: vi.fn() };
    renderHolonFill(parent as unknown as Konva.Container, makeUnit('h', makeChain(12)), 490, 380, {
      depth: 3,
      channels: ALL_CHANNELS,
      colors: COLORS,
    });
    const shapesAt3 = registry.shapes;
    const groupsAt3 = registry.groups.length;
    registry.shapes = 0;
    registry.groups.length = 0;
    renderHolonFill(parent as unknown as Konva.Container, makeUnit('h', makeChain(12)), 490, 380, {
      depth: 10,
      channels: ALL_CHANNELS,
      colors: COLORS,
    });
    expect(registry.shapes).toBeGreaterThan(shapesAt3);
    expect(registry.groups.length).toBeGreaterThan(groupsAt3);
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

  it('holon without recursion gets the [+] marker and label; with recursion it gets a mini diagram instead', () => {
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

  it('enlarges the op circle of filled holons but keeps the one-level position', () => {
    const system = makeChain(2);
    renderUnitsLayer(mockLayer(), system, vi.fn(), COLORS, {
      depth: 5,
      channels: ALL_CHANNELS,
    });
    const op = registry.circles.find((c) => c.name === 's1-op-0');
    const expected = holonMiniGeometry(system.s1[0].children!).opsR;
    expect(expected).toBeGreaterThan(CIRCLE_R);
    expect(op!.radius as number).toBeCloseTo(expected, 9);
    // same position as a one-level rendering: (CIRCLE_X, rowY)
    expect(op!.x as number).toBe(CIRCLE_X);
    expect(op!.y as number).toBe(ROW_0);

    // without recursion the standard radius is kept too
    registry.circles.length = 0;
    renderUnitsLayer(mockLayer(), system, vi.fn(), COLORS);
    const plain = registry.circles.find((c) => c.name === 's1-op-0');
    expect(plain!.radius as number).toBe(CIRCLE_R);
    expect(plain!.x as number).toBe(CIRCLE_X);
    expect(plain!.y as number).toBe(ROW_0);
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
