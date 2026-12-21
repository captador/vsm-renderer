/**
 * Metasystem names, hover tooltips and annotations — tests
 *
 * Covers:
 * - UnitsRenderer: every S1 unit carries its full name as tooltip content
 * - EnvironmentRenderer: env blobs (always) and the future environment (when
 *   described) carry name + description
 * - MetasystemRenderer: S5/S4/S3 names inside the bars, S3* / S2 captions
 *   right of the triangles, tooltip content attached to every element
 * - UnitsRenderer: the S3* / S2 markers of a filled holon carry the child
 *   system's tooltip
 * - tooltip helpers: describedTooltip() content rules, findTooltip() lookup
 * - AnnotationRenderer: boxes centred on the host's point, sized to the text
 *
 * Konva is mocked with recording nodes: every node keeps its constructor
 * options (Konva attrs), so tests read back what would be drawn.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { VsmSystem, S1Unit, MetasystemNode } from '../src/types';

// Konva attrs as the mock records them (any config value)
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Attrs = Record<string, any>;

const created = vi.hoisted(() => ({ nodes: [] as Array<{ kind: string; attrs: Attrs }> }));

vi.mock('konva', () => {
  class Node {
    kind = 'Node';
    attrs: Attrs;
    children: Node[] = [];
    parent: Node | null = null;
    constructor(opts?: object) {
      this.attrs = { ...(opts ?? {}) };
      created.nodes.push(this as never);
    }
    add(...nodes: Node[]) {
      for (const n of nodes) {
        n.parent = this;
        this.children.push(n);
      }
      return this;
    }
    on() {}
    fill() {}
    visible() {}
    destroyChildren() {
      this.children = [];
    }
    getAttr(key: string) {
      return this.attrs[key];
    }
    getParent() {
      return this.parent;
    }
  }
  const kind = (name: string) =>
    class extends Node {
      kind = name;
    };
  // Auto-width text measures 7 px per character of its longest line; set
  // widths wrap at that rate. Padding counts on both sides, as in Konva.
  class Text extends Node {
    kind = 'Text';
    private lines() {
      return String(this.attrs.text ?? '').split('\n');
    }
    width(v?: number): number {
      if (v !== undefined) {
        this.attrs.width = v;
        return v;
      }
      const pad = this.attrs.padding ?? 0;
      return this.attrs.width ?? Math.max(...this.lines().map((l) => l.length)) * 7 + 2 * pad;
    }
    height(): number {
      const pad = this.attrs.padding ?? 0;
      const inner = this.width() - 2 * pad;
      const rows = this.lines().reduce(
        (n, l) => n + Math.max(1, Math.ceil((l.length * 7) / inner)),
        0
      );
      return rows * this.attrs.fontSize * (this.attrs.lineHeight ?? 1) + 2 * pad;
    }
  }
  const konva = {
    Group: kind('Group'),
    Layer: kind('Layer'),
    Path: kind('Path'),
    Rect: kind('Rect'),
    Circle: kind('Circle'),
    Ellipse: kind('Ellipse'),
    Line: kind('Line'),
    Label: class extends Node {
      kind = 'Label';
      getText() {
        return { text() {} };
      }
      position() {}
    },
    Tag: kind('Tag'),
    Text,
  };
  return { default: konva, ...konva };
});

import Konva from 'konva';
import {
  renderMetasystemLayer,
  S3STAR_CAPTION,
  S2_CAPTION,
} from '../src/renderers/MetasystemRenderer';
import { renderUnitsLayer } from '../src/renderers/UnitsRenderer';
import { renderEnvironmentLayer } from '../src/renderers/EnvironmentRenderer';
import { renderAnnotationLayer } from '../src/renderers/AnnotationRenderer';
import {
  findTooltip,
  describedTooltip,
  tooltipAnchorRect,
  TOOLTIP_ATTR,
} from '../src/renderers/tooltip';
import { COLORS, getColors } from '../src/utils/palette';
import {
  S5,
  S3,
  S2,
  S3STAR,
  ANNOTATION_FONT_SIZE,
  ANNOTATION_PADDING,
  ANNOTATION_MAX_WIDTH,
  CANVAS_WIDTH,
} from '../src/layout';

// ============================================================================
// Fixtures
// ============================================================================

function makeSystem(
  id: string,
  meta: Partial<Record<string, Omit<MetasystemNode, 'id'>>> = {}
): VsmSystem {
  const node = (k: string): MetasystemNode => ({ id: `${id}-${k}`, ...meta[k] });
  const s1: S1Unit[] = [
    { id: `${id}-u0`, name: 'Unit 0', operation: { id: 'op0' }, management: { id: 'mg0' } },
  ];
  return {
    id,
    name: id,
    s1,
    metasystem: {
      s2: node('s2'),
      s3: node('s3'),
      s3star: node('s3star'),
      s4: node('s4'),
      s5: node('s5'),
    },
    environments: [],
    futureEnvironment: { id: `${id}-future` },
  };
}

const NAMED = {
  s5: { name: 'Policy', description: 'Identity and ethos.' },
  s4: { name: 'Intelligence' },
  s3: { name: 'Control', description: 'Here and now.' },
  s3star: { name: 'Audit', description: 'Sporadic checks.' },
  s2: { name: 'Coordination' },
};

function layer(): Konva.Layer {
  return new Konva.Layer() as Konva.Layer;
}

const nodes = (kind: string) => created.nodes.filter((n) => n.kind === kind);
const named = (name: string) => created.nodes.find((n) => n.attrs.name === name);
const texts = () => nodes('Text').map((n) => n.attrs);

beforeEach(() => {
  created.nodes.length = 0;
});

// ============================================================================
// MetasystemRenderer
// ============================================================================

describe('renderMetasystemLayer() — names', () => {
  it('draws each bar name inside the bar, right of its number', () => {
    renderMetasystemLayer(layer(), makeSystem('sys', NAMED), vi.fn());

    const s5Name = named('meta-s5-name')!.attrs;
    expect(s5Name.text).toBe('Policy');
    expect(s5Name.x).toBeGreaterThan(S5.x);
    expect(s5Name.x + s5Name.width).toBeLessThanOrEqual(S5.x + S5.width);
    expect(s5Name.ellipsis).toBe(true);
    // the number moves into a left column
    const five = texts().find((t) => t.text === '5')!;
    expect(five.width).toBeLessThan(S5.width);
    expect(five.x + five.width).toBeLessThanOrEqual(s5Name.x);
    expect(named('meta-s4-name')!.attrs.text).toBe('Intelligence');
    expect(named('meta-s3-name')!.attrs.text).toBe('Control');
  });

  it('keeps the centred number only when a bar has no name', () => {
    renderMetasystemLayer(layer(), makeSystem('sys'), vi.fn());

    expect(named('meta-s5-name')).toBeUndefined();
    const five = texts().find((t) => t.text === '5')!;
    expect(five.width).toBe(S5.width);
    expect(five.align).toBe('center');
  });

  it('draws S3* and S2 names as captions right of the triangles', () => {
    renderMetasystemLayer(layer(), makeSystem('sys', NAMED), vi.fn());

    const s3star = named('meta-s3star-caption')!.attrs;
    expect(s3star.text).toBe('Audit');
    expect(s3star).toMatchObject(S3STAR_CAPTION);
    expect(s3star.listening).toBe(false);
    const s2 = named('meta-s2-caption')!.attrs;
    expect(s2.text).toBe('Coordination');
    expect(s2).toMatchObject(S2_CAPTION);
  });

  it('places the captions between the triangles and their neighbours', () => {
    // S3*: right of the ▽, left of the S3 bar; S2: right of the △, inside the canvas
    expect(S3STAR_CAPTION.x).toBeGreaterThan(S3STAR.cx + 30);
    expect(S3STAR_CAPTION.x + S3STAR_CAPTION.width).toBeLessThan(S3.x);
    expect(S2_CAPTION.x).toBeGreaterThan(S2.cx + 30);
    expect(S2_CAPTION.x + S2_CAPTION.width).toBeLessThan(CANVAS_WIDTH);
    expect(S3STAR_CAPTION.width).toBeGreaterThan(60);
    expect(S2_CAPTION.width).toBeGreaterThan(60);
  });

  it('draws no captions for unnamed or blank-named triangles', () => {
    renderMetasystemLayer(
      layer(),
      makeSystem('sys', { s3star: { name: '   ' }, s2: { description: 'only text' } }),
      vi.fn()
    );
    expect(named('meta-s3star-caption')).toBeUndefined();
    expect(named('meta-s2-caption')).toBeUndefined();
  });

  it('colors captions for the theme and bar names dark on every bar', () => {
    const dark = getColors('dark');
    renderMetasystemLayer(layer(), makeSystem('sys', NAMED), vi.fn(), dark);
    expect(named('meta-s2-caption')!.attrs.fill).toBe(dark.caption);
    expect(dark.caption).not.toBe(COLORS.caption);
    expect(named('meta-s5-name')!.attrs.fill).toBe(dark.label);
  });
});

describe('renderMetasystemLayer() — tooltips', () => {
  it('marks every element with its name and description', () => {
    renderMetasystemLayer(layer(), makeSystem('sys', NAMED), vi.fn());

    expect(named('meta-s5')!.attrs[TOOLTIP_ATTR]).toEqual({
      title: 'Policy',
      body: 'Identity and ethos.',
    });
    expect(named('meta-s4')!.attrs[TOOLTIP_ATTR]).toEqual({ title: 'Intelligence' });
    expect(named('meta-s3')!.attrs[TOOLTIP_ATTR]).toEqual({
      title: 'Control',
      body: 'Here and now.',
    });
    expect(named('meta-s3star')!.attrs[TOOLTIP_ATTR]).toEqual({
      title: 'Audit',
      body: 'Sporadic checks.',
    });
    expect(named('meta-s2')!.attrs[TOOLTIP_ATTR]).toEqual({ title: 'Coordination' });
  });

  it('leaves elements without name and description unmarked', () => {
    renderMetasystemLayer(layer(), makeSystem('sys'), vi.fn());
    for (const k of ['s5', 's4', 's3', 's3star', 's2']) {
      expect(named(`meta-${k}`)!.attrs[TOOLTIP_ATTR]).toBeUndefined();
    }
  });
});

// ============================================================================
// UnitsRenderer — holon markers
// ============================================================================

describe('renderUnitsLayer() — S1 tooltips', () => {
  it('marks each unit with its full name', () => {
    const sys = makeSystem('sys');
    sys.s1 = [
      { ...sys.s1[0], name: 'A very long operations unit name that the box truncates' },
      { id: 'u1', name: '', operation: { id: 'o1' }, management: { id: 'm1' } },
    ];
    renderUnitsLayer(layer(), sys, vi.fn());

    expect(named('unit-0')!.attrs[TOOLTIP_ATTR]).toEqual({
      title: 'A very long operations unit name that the box truncates',
    });
    // unnamed units fall back to their row label, as in the box
    expect(named('unit-1')!.attrs[TOOLTIP_ATTR]).toEqual({ title: '1b' });
  });

  it('shows the description under the name', () => {
    const sys = makeSystem('sys');
    sys.s1 = [
      { ...sys.s1[0], name: 'Bakery', description: '  Bread for the town.  ' },
      {
        id: 'u1',
        name: '',
        description: 'Unnamed but described',
        operation: { id: 'o1' },
        management: { id: 'm1' },
      },
      {
        id: 'u2',
        name: 'Blank',
        description: '   ',
        operation: { id: 'o2' },
        management: { id: 'm2' },
      },
    ];
    renderUnitsLayer(layer(), sys, vi.fn());

    expect(named('unit-0')!.attrs[TOOLTIP_ATTR]).toEqual({
      title: 'Bakery',
      body: 'Bread for the town.',
    });
    expect(named('unit-1')!.attrs[TOOLTIP_ATTR]).toEqual({
      title: '1b',
      body: 'Unnamed but described',
    });
    expect(named('unit-2')!.attrs[TOOLTIP_ATTR]).toEqual({ title: 'Blank' });
  });

  it('draws no canvas tooltip of its own', () => {
    renderUnitsLayer(layer(), makeSystem('sys'), vi.fn());
    expect(nodes('Label')).toHaveLength(0);
  });

  it('marks a filled holon and the units inside it separately', () => {
    const child = makeSystem('child');
    child.s1[0].name = 'Inner unit';
    const parent = makeSystem('parent');
    parent.s1 = [{ ...parent.s1[0], name: 'Holon', children: child }];
    const channels = { a: true, b: true, c: true, d: true, e: true, f: true, g: false };

    renderUnitsLayer(layer(), parent, vi.fn(), COLORS, { depth: 1, channels });

    const titles = nodes('Group')
      .map((n) => n.attrs[TOOLTIP_ATTR]?.title)
      .filter(Boolean);
    expect(titles).toEqual(expect.arrayContaining(['Holon', 'Inner unit']));
  });
});

describe('renderUnitsLayer() — holon S3* / S2 markers', () => {
  it("carry the child system's tooltips in recursive mode", () => {
    const child = makeSystem('child', NAMED);
    const parent = makeSystem('parent');
    parent.s1 = [{ ...parent.s1[0], children: child }];
    const channels = { a: true, b: true, c: true, d: true, e: true, f: true, g: false };

    renderUnitsLayer(layer(), parent, vi.fn(), COLORS, { depth: 1, channels });

    expect(named('holon-s3star-0')!.attrs[TOOLTIP_ATTR]).toEqual({
      title: 'Audit',
      body: 'Sporadic checks.',
    });
    expect(named('holon-s2-0')!.attrs[TOOLTIP_ATTR]).toEqual({ title: 'Coordination' });
  });
});

// ============================================================================
// EnvironmentRenderer
// ============================================================================

describe('renderEnvironmentLayer() — tooltips', () => {
  function envSystem(): VsmSystem {
    const sys = makeSystem('sys');
    sys.environments = [
      { id: 'env-a', s1Id: sys.s1[0].id, name: 'Market A', description: '  Retail buyers.  ' },
      { id: 'env-b', s1Id: sys.s1[0].id },
      { id: 'env-x', name: 'Unclear slice', description: 'Not mapped yet.' },
    ];
    return sys;
  }

  it('marks every env blob with its label and description', () => {
    renderEnvironmentLayer(layer(), envSystem(), vi.fn());

    expect(named('env-0')!.attrs[TOOLTIP_ATTR]).toEqual({
      title: 'Market A',
      body: 'Retail buyers.',
    });
    // unnamed: the id, as drawn on the blob
    expect(named('env-1')!.attrs[TOOLTIP_ATTR]).toEqual({ title: 'env-b' });
    // not-mapped slice ("?" on the canvas): the tooltip names it
    expect(named('env-2')!.attrs[TOOLTIP_ATTR]).toEqual({
      title: 'Unclear slice',
      body: 'Not mapped yet.',
    });
  });

  it('draws the name of a not-mapped slice under its "?" marker', () => {
    const dark = getColors('dark');
    renderEnvironmentLayer(layer(), envSystem(), vi.fn(), dark);

    const label = named('env-2-label')!.attrs;
    expect(label.text).toBe('Unclear slice');
    expect(label.fill).toBe(dark.caption);
    const mark = texts().find((t) => t.text === '?')!;
    expect(mark.fill).toBe(dark.caption);
    expect(mark.y).toBeLessThan(label.y);
    // only the shape fades, so marker and name stay readable
    expect(named('env-2')!.attrs.opacity).toBe(1);
    const shape = (
      named('env-2') as unknown as { children: Array<{ kind: string; attrs: Attrs }> }
    ).children.find((c) => c.kind === 'Path')!;
    expect(shape.attrs.opacity).toBeLessThan(1);
  });

  it('keeps the "?" marker alone on an unnamed not-mapped slice', () => {
    const sys = envSystem();
    sys.environments[2] = { id: 'env-x' };
    renderEnvironmentLayer(layer(), sys, vi.fn());
    expect(named('env-2-label')).toBeUndefined();
    expect(texts().filter((t) => t.text === '?')).toHaveLength(1);
  });

  it('still labels mapped blobs in white with their name or id', () => {
    renderEnvironmentLayer(layer(), envSystem(), vi.fn());
    expect(named('env-0-label')!.attrs).toMatchObject({ text: 'Market A', fill: COLORS.white });
    expect(named('env-1-label')!.attrs.text).toBe('env-b');
  });

  it('marks the future environment only when it has a name or description', () => {
    const sys = envSystem();
    renderEnvironmentLayer(layer(), sys, vi.fn());
    expect(named('futureEnv')!.attrs[TOOLTIP_ATTR]).toBeUndefined();

    created.nodes.length = 0;
    sys.futureEnvironment = { id: 'f', description: 'Regulation and technology trends.' };
    renderEnvironmentLayer(layer(), sys, vi.fn());
    expect(named('futureEnv')!.attrs[TOOLTIP_ATTR]).toEqual({
      title: 'Future environment',
      body: 'Regulation and technology trends.',
    });

    created.nodes.length = 0;
    sys.futureEnvironment = { id: 'f', name: 'Markets in 2030' };
    renderEnvironmentLayer(layer(), sys, vi.fn());
    expect(named('futureEnv')!.attrs[TOOLTIP_ATTR]).toEqual({ title: 'Markets in 2030' });
  });
});

// ============================================================================
// Tooltip helpers
// ============================================================================

describe('describedTooltip()', () => {
  it('uses the name as title and the description as body, trimmed', () => {
    expect(
      describedTooltip({ id: 'x', name: ' Policy ', description: ' Why we exist. ' }, 'System 5')
    ).toEqual({
      title: 'Policy',
      body: 'Why we exist.',
    });
  });

  it('falls back to the role title when only a description is given', () => {
    expect(describedTooltip({ id: 'x', description: 'Damps oscillation.' }, 'System 2')).toEqual({
      title: 'System 2',
      body: 'Damps oscillation.',
    });
  });

  it('returns undefined without name and description', () => {
    expect(describedTooltip({ id: 'x' }, 'System 2')).toBeUndefined();
    expect(describedTooltip({ id: 'x', name: '', description: '  ' }, 'System 2')).toBeUndefined();
  });
});

describe('findTooltip()', () => {
  const fake = (content?: object, parent: unknown = null) => ({
    getAttr: (k: string) => (k === TOOLTIP_ATTR ? content : undefined),
    getParent: () => parent,
  });

  it('finds the content on an ancestor of the hit shape', () => {
    const group = fake({ title: 'S5' });
    const rect = fake(undefined, group);
    expect(findTooltip(rect as never)).toEqual({ node: group, content: { title: 'S5' } });
  });

  it('prefers the innermost marked node', () => {
    const outer = fake({ title: 'outer' });
    const inner = fake({ title: 'inner' }, outer);
    expect(findTooltip(fake(undefined, inner) as never)!.content.title).toBe('inner');
  });

  it('returns null when nothing up the chain is marked', () => {
    expect(findTooltip(fake(undefined, fake()) as never)).toBeNull();
    expect(findTooltip(null)).toBeNull();
  });
});

describe('tooltipAnchorRect()', () => {
  const shape = (x: number, y: number, width: number, height: number) => ({
    getClientRect: () => ({ x, y, width, height }),
  });
  const group = (children: object[], own = { x: 0, y: 0, width: 999, height: 999 }) => ({
    getClientRect: () => own,
    getChildren: () => children,
  });

  it("uses a shape's own bounds", () => {
    expect(tooltipAnchorRect(shape(1, 2, 3, 4))).toEqual({ x: 1, y: 2, width: 3, height: 4 });
  });

  it('unites the direct child shapes of a group, leaving nested groups out', () => {
    // circle + box of a holon; the window group (unclipped, oversized) is ignored
    const window = group([shape(-500, -500, 2000, 2000)]);
    const rect = tooltipAnchorRect(group([shape(10, 50, 40, 40), window, shape(30, 0, 60, 30)]));
    expect(rect).toEqual({ x: 10, y: 0, width: 80, height: 90 });
  });

  it("falls back to the group's bounds when it has no direct shapes", () => {
    const own = { x: 5, y: 6, width: 7, height: 8 };
    expect(tooltipAnchorRect(group([group([])], own))).toEqual(own);
  });
});

// ============================================================================
// AnnotationRenderer
// ============================================================================

describe('renderAnnotationLayer()', () => {
  const box = (i: number) => {
    const g = named(`annotation-${i}`)!;
    const rect = (
      g as unknown as { children: Array<{ kind: string; attrs: Attrs }> }
    ).children.find((c) => c.kind === 'Rect')!;
    return { g: g.attrs, rect: rect.attrs };
  };

  it('centres a box sized to its text on the given point', () => {
    renderAnnotationLayer(layer(), [{ text: 'Hello', x: 300, y: 200 }]);

    const { g, rect } = box(0);
    const w = 5 * 7 + 2 * ANNOTATION_PADDING;
    const h = ANNOTATION_FONT_SIZE * 1.3 + 2 * ANNOTATION_PADDING;
    expect(rect.width).toBe(w);
    expect(rect.height).toBeCloseTo(h);
    expect(g.x + rect.width / 2).toBe(300);
    expect(g.y + rect.height / 2).toBeCloseTo(200);
    expect(g.listening).toBe(false);
  });

  it('wraps long text at ANNOTATION_MAX_WIDTH', () => {
    const text = 'word '.repeat(40).trim();
    renderAnnotationLayer(layer(), [{ text, x: 450, y: 500 }]);

    const { g, rect } = box(0);
    expect(rect.width).toBe(ANNOTATION_MAX_WIDTH);
    expect(rect.height).toBeGreaterThan(2 * ANNOTATION_FONT_SIZE);
    expect(g.x).toBe(450 - ANNOTATION_MAX_WIDTH / 2);
  });

  it('keeps explicit line breaks (box as wide as the longest line)', () => {
    renderAnnotationLayer(layer(), [{ text: 'short\na longer line', x: 0, y: 0 }]);
    const { rect } = box(0);
    expect(rect.width).toBe('a longer line'.length * 7 + 2 * ANNOTATION_PADDING);
    expect(rect.height).toBeCloseTo(2 * ANNOTATION_FONT_SIZE * 1.3 + 2 * ANNOTATION_PADDING);
  });

  it('skips blank text and non-finite coordinates', () => {
    renderAnnotationLayer(layer(), [
      { text: '  ', x: 1, y: 1 },
      { text: 'ok', x: Number.NaN, y: 1 },
      { text: 'drawn', x: 5, y: 5 },
    ]);
    expect(named('annotation-0')).toBeUndefined();
    expect(named('annotation-1')).toBeUndefined();
    expect(named('annotation-2')).toBeDefined();
  });

  it('uses the theme note colors', () => {
    const dark = getColors('dark');
    renderAnnotationLayer(layer(), [{ text: 'Note', x: 0, y: 0 }], dark);
    expect(box(0).rect.fill).toBe(dark.noteFill);
    expect(box(0).rect.stroke).toBe(dark.noteStroke);
    expect(nodes('Text').at(-1)!.attrs.fill).toBe(dark.noteText);
  });
});
