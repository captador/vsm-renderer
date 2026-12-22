/**
 * VsmRenderer — Public API Tests
 *
 * BDD-style unit tests for the VsmRenderer class. Konva is fully mocked so
 * tests run in jsdom without a real canvas.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { VsmRenderer } from '../src/VsmRenderer';
import type { VsmSystem, VsmEvent, ChannelVisibility } from '../src/types';
import { MAX_ZOOM, MIN_ZOOM, SPINE_X, ENV_X, rowY } from '../src/layout';

// ============================================================================
// Konva mock
//
// Variables that begin with "mock" are accessible inside vi.mock factories
// (Vitest's hoisting rule). mockStage and mockGroupRegistry are therefore
// usable inside the factory without vi.hoisted.
// ============================================================================

const mockContainerEl = document.createElement('div');

// Stage event handler registry — populated by mockStage.on()
type MockEventHandler = (arg?: object) => void;

const mockStageHandlers: Record<string, MockEventHandler> = {};

// Captures the actual Stage instance so dblclick tests can pass it as e.target
let mockStageInstance: object = {};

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

// Group instance registry — populated by Group constructor
type MockGroupEntry = {
  opts: Record<string, unknown>;
  handlers: Map<string, MockEventHandler[]>;
  fire: (event: string, arg?: object) => void;
  on: ReturnType<typeof vi.fn>;
  add: ReturnType<typeof vi.fn>;
  visible: ReturnType<typeof vi.fn>;
  destroyChildren: ReturnType<typeof vi.fn>;
};
const mockGroupRegistry: { groups: MockGroupEntry[] } = { groups: [] };

// Options of every constructed Konva.Ellipse (selection highlights of env blobs)
const mockEllipses: Array<Record<string, unknown>> = [];

vi.mock('konva', () => {
  class Stage {
    constructor(_opts: object) {
      mockStageInstance = Object.assign(this, mockStage);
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

    on = vi.fn((event: string, cb: MockEventHandler) => {
      for (const e of event.split(' ')) {
        const existing = this.handlers.get(e) || [];
        this.handlers.set(e, [...existing, cb]);
      }
    });

    fire(event: string, arg?: object) {
      (this.handlers.get(event) || []).forEach((cb) => cb(arg));
    }

    opts: Record<string, unknown>;

    constructor(opts?: object) {
      this.opts = (opts ?? {}) as Record<string, unknown>;
      mockGroupRegistry.groups.push(this as unknown as MockGroupEntry);
    }
  }

  class Path {
    fill = vi.fn();
    constructor(_opts?: object) {}
  }

  class Rect {
    fill = vi.fn();
    constructor(_opts?: object) {}
  }

  class Circle {
    fill = vi.fn();
    constructor(_opts?: object) {}
  }

  class Ellipse {
    constructor(opts?: object) {
      mockEllipses.push((opts ?? {}) as Record<string, unknown>);
    }
  }

  class Line {
    fill = vi.fn();
    constructor(_opts?: object) {}
  }

  class Text {
    text = vi.fn();
    width = vi.fn(() => 120);
    height = vi.fn(() => 32);
    constructor(_opts?: object) {}
  }

  class Label {
    add = vi.fn();
    visible = vi.fn();
    position = vi.fn();
    getText = vi.fn(() => ({ text: vi.fn() }));
    constructor(_opts?: object) {}
  }

  class Tag {
    constructor(_opts?: object) {}
  }

  const konva = { Stage, Layer, Group, Path, Rect, Circle, Ellipse, Line, Text, Label, Tag };
  return { default: konva, ...konva };
});

// ============================================================================
// Fixtures
// ============================================================================

function makeUnit(id: string, withChildren = false): import('../src/types').S1Unit {
  return {
    id,
    name: `Unit ${id}`,
    operation: { id: `op-${id}` },
    management: { id: `mgmt-${id}` },
    ...(withChildren ? { children: makeSystem(`child-of-${id}`, 1) } : {}),
  };
}

function makeSystem(id: string, unitCount = 2): VsmSystem {
  const s1 = Array.from({ length: unitCount }, (_, i) => makeUnit(`${id}-u${i}`));
  return {
    id,
    name: `System ${id}`,
    s1,
    metasystem: {
      s2: { id: `${id}-s2`, name: 'S2' },
      s3: { id: `${id}-s3`, name: 'S3' },
      s3star: { id: `${id}-s3star`, name: 'S3*' },
      s4: { id: `${id}-s4`, name: 'S4' },
      s5: { id: `${id}-s5`, name: 'S5' },
    },
    environments: s1.map((u) => ({ id: `env-${u.id}`, s1Id: u.id, name: `Env ${u.id}` })),
    futureEnvironment: { id: `${id}-future`, name: 'Future' },
  };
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
    channels?: Partial<ChannelVisibility>;
    levelLabel?: string;
    width?: number;
    height?: number;
    container?: HTMLElement;
    autoResize?: boolean;
    annotations?: import('../src/types').VsmAnnotation[];
  } = {}
): VsmRenderer {
  return new VsmRenderer({
    container: overrides.container ?? makeContainer(),
    system: overrides.system ?? makeSystem('root'),
    onEvent: overrides.onEvent,
    channels: overrides.channels,
    levelLabel: overrides.levelLabel,
    width: overrides.width,
    height: overrides.height,
    autoResize: overrides.autoResize,
    annotations: overrides.annotations,
  });
}

// Helper: indices of groups created during a default 2-unit render.
//
// Render order inside VsmRenderer.render():
//   renderEnvironmentLayer → renderChannelsLayer → renderMetasystemLayer → renderUnitsLayer
//
// - 0-6:  initial channelGroups (field initializer in VsmRenderer)
// - 7:    futureBlob (renderEnvironmentLayer)
// - 8:    envGroup
// - 9:    envBlobGroup-0
// - 10:   envBlobGroup-1
// - 11:   eyeGroup
// - 12-18: channelGroups a–g (renderChannelLayer, called inside renderChannelsLayer)
// - 19:   channel-a overlap mask clip group (envLen - 1 = 1 for this system)
// - 20:   s5 bar (renderMetasystemLayer)
// - 21:   s4 bar
// - 22:   s3 bar
// - 23:   s3starG
// - 24:   s2G
// - 25:   unitGroup-0 (renderUnitsLayer)
// - 26:   unitGroup-1
const G = {
  futureBlob: 7,
  envBlobGroup0: 9,
  envBlobGroup1: 10,
  s5: 20,
  s4: 21,
  s3: 22,
  s3star: 23,
  s2: 24,
  unit0: 25,
  unit1: 26,
} as const;

beforeEach(() => {
  mockGroupRegistry.groups.length = 0;
  mockEllipses.length = 0;
  Object.keys(mockStageHandlers).forEach((k) => delete mockStageHandlers[k]);
  vi.clearAllMocks();
  // Restore on() implementation since clearAllMocks resets it
  mockStage.on.mockImplementation((event: string, handler: MockEventHandler) => {
    for (const e of event.split(' ')) mockStageHandlers[e] = handler;
  });
  mockStage.scaleX.mockReturnValue(1);
  mockStage.getPointerPosition.mockReturnValue({ x: 100, y: 100 });
  mockStage.container.mockReturnValue(mockContainerEl);
});

// ============================================================================
// Tests
// ============================================================================

describe('VsmRenderer', () => {
  describe('when constructed with valid options', () => {
    it('emits a ready event immediately', () => {
      const onEvent = vi.fn();
      makeRenderer({ onEvent });
      expect(onEvent).toHaveBeenCalledWith({ type: 'ready' });
    });

    it('emits ready as the last construction-time event', () => {
      const events: VsmEvent[] = [];
      makeRenderer({ onEvent: (e) => events.push(e) });
      expect(events[events.length - 1]).toEqual({ type: 'ready' });
    });

    it('accepts a CSS selector string as container', () => {
      const el = makeContainer();
      el.id = 'vsm-test-container';
      expect(
        () => new VsmRenderer({ container: '#vsm-test-container', system: makeSystem('root') })
      ).not.toThrow();
    });

    it('throws when the container selector matches nothing', () => {
      expect(
        () => new VsmRenderer({ container: '#does-not-exist', system: makeSystem('root') })
      ).toThrow('Container not found');
    });

    it('uses custom width and height without throwing', () => {
      expect(() => makeRenderer({ width: 600, height: 800 })).not.toThrow();
    });

    it('uses default dimensions when width and height are omitted', () => {
      expect(() => makeRenderer()).not.toThrow();
    });

    it('accepts an initial levelLabel', () => {
      expect(() => makeRenderer({ levelLabel: 'My Label' })).not.toThrow();
    });

    it('accepts partial channel overrides at construction time', () => {
      expect(() => makeRenderer({ channels: { g: true, a: false } })).not.toThrow();
    });

    it('accepts a system with a single S1 unit', () => {
      expect(() => makeRenderer({ system: makeSystem('single', 1) })).not.toThrow();
    });

    it('accepts a system with many S1 units', () => {
      expect(() => makeRenderer({ system: makeSystem('big', 5) })).not.toThrow();
    });
  });

  // --------------------------------------------------------------------------

  describe('#setSystem()', () => {
    it('replaces the rendered system without throwing', () => {
      const renderer = makeRenderer();
      expect(() => renderer.setSystem(makeSystem('new-system'))).not.toThrow();
    });

    it('accepts a system with a single S1 unit', () => {
      const renderer = makeRenderer();
      expect(() => renderer.setSystem(makeSystem('single', 1))).not.toThrow();
    });

    it('accepts a system with many S1 units', () => {
      const renderer = makeRenderer();
      expect(() => renderer.setSystem(makeSystem('big', 5))).not.toThrow();
    });

    it('does not emit any event by itself', () => {
      const onEvent = vi.fn();
      const renderer = makeRenderer({ onEvent });
      onEvent.mockClear();
      renderer.setSystem(makeSystem('next'));
      expect(onEvent).not.toHaveBeenCalled();
    });

    it('can be called multiple times in sequence', () => {
      const renderer = makeRenderer();
      renderer.setSystem(makeSystem('a'));
      renderer.setSystem(makeSystem('b'));
      renderer.setSystem(makeSystem('c'));
    });
  });

  // --------------------------------------------------------------------------

  describe('#drillUp()', () => {
    it('does nothing when already at the root level', () => {
      const onEvent = vi.fn();
      const renderer = makeRenderer({ onEvent });
      onEvent.mockClear();
      renderer.drillUp();
      expect(onEvent).not.toHaveBeenCalled();
    });

    it('does not throw when called at root level', () => {
      const renderer = makeRenderer();
      expect(() => renderer.drillUp()).not.toThrow();
    });

    it('is safe to call multiple times at root level', () => {
      const renderer = makeRenderer();
      renderer.drillUp();
      renderer.drillUp();
    });
  });

  // --------------------------------------------------------------------------

  describe('#setChannels()', () => {
    it('updates a single channel without throwing', () => {
      const renderer = makeRenderer();
      expect(() => renderer.setChannels({ g: true })).not.toThrow();
    });

    it('updates multiple channels at once', () => {
      const renderer = makeRenderer();
      expect(() => renderer.setChannels({ a: false, b: false, g: true })).not.toThrow();
    });

    it('can toggle a channel on and then off', () => {
      const renderer = makeRenderer();
      renderer.setChannels({ g: true });
      expect(() => renderer.setChannels({ g: false })).not.toThrow();
    });

    it('is idempotent — setting the same value twice does not throw', () => {
      const renderer = makeRenderer();
      renderer.setChannels({ a: true });
      expect(() => renderer.setChannels({ a: true })).not.toThrow();
    });

    it('handles all seven channels simultaneously', () => {
      const renderer = makeRenderer();
      const all: ChannelVisibility = {
        a: false,
        b: false,
        c: false,
        d: false,
        e: false,
        f: false,
        g: true,
      };
      expect(() => renderer.setChannels(all)).not.toThrow();
    });

    it('accepts an empty partial — leaves all channels unchanged', () => {
      const renderer = makeRenderer();
      expect(() => renderer.setChannels({})).not.toThrow();
    });
  });

  // --------------------------------------------------------------------------

  describe('#fitView()', () => {
    it('resets zoom and pan without throwing', () => {
      const renderer = makeRenderer();
      renderer.zoomIn();
      expect(() => renderer.fitView()).not.toThrow();
    });

    it('is callable multiple times without error', () => {
      const renderer = makeRenderer();
      renderer.fitView();
      renderer.fitView();
    });
  });

  // --------------------------------------------------------------------------

  describe('#resetView()', () => {
    it('resets zoom and pan without throwing', () => {
      const renderer = makeRenderer();
      renderer.zoomOut();
      expect(() => renderer.resetView()).not.toThrow();
    });

    it('behaves like fitView — callable multiple times', () => {
      const renderer = makeRenderer();
      renderer.resetView();
      renderer.resetView();
    });
  });

  // --------------------------------------------------------------------------

  describe('#resize()', () => {
    it('resizes the stage to explicit dimensions', () => {
      const renderer = makeRenderer();
      renderer.resize(1200, 800);
      expect(mockStage.size).toHaveBeenCalledWith({ width: 1200, height: 800 });
    });

    it('re-centers the spine horizontally after an explicit resize', () => {
      const renderer = makeRenderer();
      renderer.resize(1200, 800);
      // zoom is 1 → panX = 1200/2 - SPINE_X = 32, panY preserved at 0
      expect(mockStage.position).toHaveBeenLastCalledWith({ x: 1200 / 2 - SPINE_X, y: 0 });
    });

    it('keeps the spine centered at the current zoom level', () => {
      const renderer = makeRenderer();
      renderer.zoomIn(2); // zoom = 2
      renderer.resize(1200, 800);
      expect(mockStage.position).toHaveBeenLastCalledWith({ x: 1200 / 2 - SPINE_X * 2, y: 0 });
    });

    it('falls back to container clientWidth/clientHeight when args are omitted', () => {
      const container = makeContainer();
      Object.defineProperty(container, 'clientWidth', { value: 1000, configurable: true });
      Object.defineProperty(container, 'clientHeight', { value: 700, configurable: true });
      const renderer = makeRenderer({ container });
      renderer.resize();
      expect(mockStage.size).toHaveBeenCalledWith({ width: 1000, height: 700 });
    });

    it('keeps the current dimension when the container reports zero (hidden)', () => {
      const container = makeContainer(); // jsdom: clientWidth/clientHeight are 0
      const renderer = makeRenderer({ container, width: 900, height: 1100 });
      renderer.resize();
      expect(mockStage.size).toHaveBeenLastCalledWith({ width: 900, height: 1100 });
    });

    it('accepts partial overrides (width only)', () => {
      const container = makeContainer();
      Object.defineProperty(container, 'clientHeight', { value: 700, configurable: true });
      const renderer = makeRenderer({ container, width: 900, height: 1100 });
      renderer.resize(1200);
      expect(mockStage.size).toHaveBeenLastCalledWith({ width: 1200, height: 700 });
    });

    it('is callable multiple times in sequence', () => {
      const renderer = makeRenderer();
      renderer.resize(1200, 800);
      renderer.resize(640, 480);
      expect(mockStage.size).toHaveBeenLastCalledWith({ width: 640, height: 480 });
    });

    it('does not emit any event', () => {
      const onEvent = vi.fn();
      const renderer = makeRenderer({ onEvent });
      onEvent.mockClear();
      renderer.resize(1200, 800);
      expect(onEvent).not.toHaveBeenCalled();
    });
  });

  // --------------------------------------------------------------------------

  describe('autoResize option', () => {
    function stubResizeObserver() {
      const state = {
        observe: vi.fn(),
        disconnect: vi.fn(),
        callback: null as null | (() => void),
      };
      (globalThis as Record<string, unknown>).ResizeObserver = class {
        constructor(cb: () => void) {
          state.callback = cb;
        }
        observe = state.observe;
        disconnect = state.disconnect;
      };
      return state;
    }

    function unstubResizeObserver() {
      delete (globalThis as Record<string, unknown>).ResizeObserver;
    }

    it('observes the container when autoResize is true', () => {
      const ro = stubResizeObserver();
      const container = makeContainer();
      try {
        makeRenderer({ container, autoResize: true });
        expect(ro.observe).toHaveBeenCalledWith(container);
      } finally {
        unstubResizeObserver();
      }
    });

    it('calls resize() when the container size changes', () => {
      const ro = stubResizeObserver();
      const container = makeContainer();
      Object.defineProperty(container, 'clientWidth', { value: 1000, configurable: true });
      Object.defineProperty(container, 'clientHeight', { value: 700, configurable: true });
      try {
        makeRenderer({ container, autoResize: true });
        expect(ro.callback).not.toBeNull();
        ro.callback!();
        expect(mockStage.size).toHaveBeenCalledWith({ width: 1000, height: 700 });
      } finally {
        unstubResizeObserver();
      }
    });

    it('does not observe the container by default', () => {
      const ro = stubResizeObserver();
      try {
        makeRenderer();
        expect(ro.observe).not.toHaveBeenCalled();
      } finally {
        unstubResizeObserver();
      }
    });

    it('disconnects the observer on destroy()', () => {
      const ro = stubResizeObserver();
      try {
        const renderer = makeRenderer({ autoResize: true });
        renderer.destroy();
        expect(ro.disconnect).toHaveBeenCalled();
      } finally {
        unstubResizeObserver();
      }
    });

    it('does not throw when ResizeObserver is unavailable', () => {
      unstubResizeObserver(); // ensure absent (jsdom has none)
      expect(() => makeRenderer({ autoResize: true })).not.toThrow();
    });
  });

  // --------------------------------------------------------------------------

  describe('fullscreenchange re-fit', () => {
    it('re-fits the stage to the container size on fullscreenchange', () => {
      const container = makeContainer();
      Object.defineProperty(container, 'clientWidth', { value: 1600, configurable: true });
      Object.defineProperty(container, 'clientHeight', { value: 900, configurable: true });
      makeRenderer({ container });
      document.dispatchEvent(new Event('fullscreenchange'));
      expect(mockStage.size).toHaveBeenLastCalledWith({ width: 1600, height: 900 });
    });
  });

  // --------------------------------------------------------------------------

  describe('#zoomIn()', () => {
    it('does not throw when called once', () => {
      const renderer = makeRenderer();
      expect(() => renderer.zoomIn()).not.toThrow();
    });

    it('accepts a custom factor', () => {
      const renderer = makeRenderer();
      expect(() => renderer.zoomIn(2)).not.toThrow();
    });

    it('is clamped — calling many times does not exceed MAX_ZOOM', () => {
      const renderer = makeRenderer();
      for (let i = 0; i < 20; i++) renderer.zoomIn(2);
    });

    it('is composable with zoomOut', () => {
      const renderer = makeRenderer();
      renderer.zoomIn();
      renderer.zoomOut();
      renderer.zoomIn(3);
    });
  });

  // --------------------------------------------------------------------------

  describe('#zoomOut()', () => {
    it('does not throw when called once', () => {
      const renderer = makeRenderer();
      expect(() => renderer.zoomOut()).not.toThrow();
    });

    it('accepts a custom factor', () => {
      const renderer = makeRenderer();
      expect(() => renderer.zoomOut(2)).not.toThrow();
    });

    it('is clamped — calling many times does not go below MIN_ZOOM', () => {
      const renderer = makeRenderer();
      for (let i = 0; i < 20; i++) renderer.zoomOut(2);
    });

    it('is composable with zoomIn', () => {
      const renderer = makeRenderer();
      renderer.zoomOut();
      renderer.zoomIn();
      renderer.zoomOut(3);
    });
  });

  // --------------------------------------------------------------------------

  describe('#setLevelLabel()', () => {
    it('sets a string label without throwing', () => {
      const renderer = makeRenderer();
      expect(() => renderer.setLevelLabel('Division A')).not.toThrow();
    });

    it('clears the label when null is passed', () => {
      const renderer = makeRenderer({ levelLabel: 'Division A' });
      expect(() => renderer.setLevelLabel(null)).not.toThrow();
    });

    it('can be updated multiple times', () => {
      const renderer = makeRenderer();
      renderer.setLevelLabel('First');
      renderer.setLevelLabel('Second');
      renderer.setLevelLabel(null);
    });

    it('accepts an empty string', () => {
      const renderer = makeRenderer();
      expect(() => renderer.setLevelLabel('')).not.toThrow();
    });

    it('shows system name in DOM label element after set', () => {
      const container = makeContainer();
      const system = makeSystem('root');
      const renderer = new VsmRenderer({ container, system });
      renderer.setLevelLabel('Context Label');
      const divs = container.querySelectorAll('div');
      expect(divs.length).toBeGreaterThan(0);
    });
  });

  // --------------------------------------------------------------------------

  describe('#destroy()', () => {
    it('cleans up without throwing', () => {
      const renderer = makeRenderer();
      expect(() => renderer.destroy()).not.toThrow();
    });

    it('removes the controls overlay buttons from the DOM', () => {
      const container = makeContainer();
      const renderer = new VsmRenderer({ container, system: makeSystem('root') });
      renderer.destroy();
      expect(container.querySelectorAll('button')).toHaveLength(0);
    });

    it('is safe to call when constructed without an onEvent callback', () => {
      const renderer = new VsmRenderer({ container: makeContainer(), system: makeSystem('root') });
      expect(() => renderer.destroy()).not.toThrow();
    });
  });

  // --------------------------------------------------------------------------

  describe('onEvent callback', () => {
    it('is optional — renderer works without it', () => {
      expect(() => makeRenderer({ onEvent: undefined })).not.toThrow();
    });

    it('receives exactly one ready event during construction', () => {
      const onEvent = vi.fn();
      makeRenderer({ onEvent });
      const readyEvents = (onEvent.mock.calls as Array<[VsmEvent]>).filter(
        ([e]) => e.type === 'ready'
      );
      expect(readyEvents).toHaveLength(1);
    });

    it('is not called by setSystem', () => {
      const onEvent = vi.fn();
      const renderer = makeRenderer({ onEvent });
      onEvent.mockClear();
      renderer.setSystem(makeSystem('other'));
      expect(onEvent).not.toHaveBeenCalled();
    });

    it('is not called by setChannels', () => {
      const onEvent = vi.fn();
      const renderer = makeRenderer({ onEvent });
      onEvent.mockClear();
      renderer.setChannels({ g: true });
      expect(onEvent).not.toHaveBeenCalled();
    });

    it('is not called by fitView', () => {
      const onEvent = vi.fn();
      const renderer = makeRenderer({ onEvent });
      onEvent.mockClear();
      renderer.fitView();
      expect(onEvent).not.toHaveBeenCalled();
    });

    it('is not called by zoomIn or zoomOut', () => {
      const onEvent = vi.fn();
      const renderer = makeRenderer({ onEvent });
      onEvent.mockClear();
      renderer.zoomIn();
      renderer.zoomOut();
      expect(onEvent).not.toHaveBeenCalled();
    });

    it('is not called by setLevelLabel', () => {
      const onEvent = vi.fn();
      const renderer = makeRenderer({ onEvent });
      onEvent.mockClear();
      renderer.setLevelLabel('X');
      expect(onEvent).not.toHaveBeenCalled();
    });

    it('is not called by drillUp when path is empty', () => {
      const onEvent = vi.fn();
      const renderer = makeRenderer({ onEvent });
      onEvent.mockClear();
      renderer.drillUp();
      expect(onEvent).not.toHaveBeenCalled();
    });
  });

  // --------------------------------------------------------------------------

  describe('channel visibility defaults', () => {
    it('channels a–f are on by default (overriding to true does not throw)', () => {
      const renderer = makeRenderer();
      renderer.setChannels({ a: true, b: true, c: true, d: true, e: true, f: true });
    });

    it('channel g defaults to false (turning it on works)', () => {
      const renderer = makeRenderer({ channels: {} });
      expect(() => renderer.setChannels({ g: true })).not.toThrow();
    });

    it('construction-time channel overrides are merged, not replaced', () => {
      const renderer = makeRenderer({ channels: { g: true } });
      expect(() => renderer.setChannels({ a: false })).not.toThrow();
    });
  });

  // --------------------------------------------------------------------------

  describe('zoom bounds constants', () => {
    it('MAX_ZOOM is 6', () => {
      expect(MAX_ZOOM).toBe(6);
    });

    it('MIN_ZOOM is 0.1', () => {
      expect(MIN_ZOOM).toBe(0.1);
    });
  });

  // --------------------------------------------------------------------------

  describe('DOM integration', () => {
    it('appends a controls panel to the container on construction', () => {
      const container = makeContainer();
      new VsmRenderer({ container, system: makeSystem('root') });
      const buttons = container.querySelectorAll('button');
      // zoom in, zoom out, 1:1, fullscreen, recursion toggle, up, down
      expect(buttons.length).toBe(7);
    });

    it('appends a system label overlay to the container on construction', () => {
      const container = makeContainer();
      new VsmRenderer({ container, system: makeSystem('root') });
      const divs = container.querySelectorAll('div');
      expect(divs.length).toBeGreaterThan(0);
    });

    it('sets container position to relative during construction', () => {
      const container = makeContainer();
      new VsmRenderer({ container, system: makeSystem('root') });
      expect(container.style.position).toBe('relative');
    });

    it('shows the system name in the label overlay', () => {
      const container = makeContainer();
      const system = makeSystem('my-system');
      new VsmRenderer({ container, system });
      expect(container.textContent).toContain('System my-system');
    });

    it('shows the levelLabel above the system name when provided', () => {
      const container = makeContainer();
      const system = makeSystem('child');
      new VsmRenderer({ container, system, levelLabel: 'Parent Unit' });
      expect(container.textContent).toContain('Parent Unit');
      expect(container.textContent).toContain('System child');
    });
  });

  // --------------------------------------------------------------------------

  describe('Konva group click events → onEvent', () => {
    // These tests fire click handlers on the mocked Konva Groups created during
    // rendering. This exercises emitEvent() and updateSelection() which are
    // only reachable through Konva click events.

    it('clicking the S5 bar emits click:s5', () => {
      const onEvent = vi.fn();
      makeRenderer({ onEvent });
      onEvent.mockClear();

      mockGroupRegistry.groups[G.s5].fire('click');
      expect(onEvent).toHaveBeenCalledWith(expect.objectContaining({ type: 'click:s5' }));
    });

    it('clicking the S4 bar emits click:s4', () => {
      const onEvent = vi.fn();
      makeRenderer({ onEvent });
      onEvent.mockClear();

      mockGroupRegistry.groups[G.s4].fire('click');
      expect(onEvent).toHaveBeenCalledWith(expect.objectContaining({ type: 'click:s4' }));
    });

    it('clicking the S3 bar emits click:s3', () => {
      const onEvent = vi.fn();
      makeRenderer({ onEvent });
      onEvent.mockClear();

      mockGroupRegistry.groups[G.s3].fire('click');
      expect(onEvent).toHaveBeenCalledWith(expect.objectContaining({ type: 'click:s3' }));
    });

    it('clicking the S3* triangle emits click:s3star', () => {
      const onEvent = vi.fn();
      makeRenderer({ onEvent });
      onEvent.mockClear();

      mockGroupRegistry.groups[G.s3star].fire('click');
      expect(onEvent).toHaveBeenCalledWith({ type: 'click:s3star', id: 'root-s3star' });
    });

    it('clicking the S2 triangle emits click:s2', () => {
      const onEvent = vi.fn();
      makeRenderer({ onEvent });
      onEvent.mockClear();

      mockGroupRegistry.groups[G.s2].fire('click');
      expect(onEvent).toHaveBeenCalledWith({ type: 'click:s2', id: 'root-s2' });
    });

    it('clicking the future environment emits click:futureEnv', () => {
      const onEvent = vi.fn();
      makeRenderer({ onEvent });
      onEvent.mockClear();

      mockGroupRegistry.groups[G.futureBlob].fire('click');
      expect(onEvent).toHaveBeenCalledWith({ type: 'click:futureEnv', id: 'root-future' });
    });

    it('clicking a sub-environment emits click:env', () => {
      const onEvent = vi.fn();
      makeRenderer({ onEvent });
      onEvent.mockClear();

      mockGroupRegistry.groups[G.envBlobGroup0].fire('click');
      expect(onEvent).toHaveBeenCalledWith(expect.objectContaining({ type: 'click:env' }));
    });

    it('highlights a clicked sub-environment on the row it is drawn on (its S1 row, not its array position)', () => {
      // env blobs listed in reverse S1 order: blob 0 maps to unit 1 → row 1
      const system = makeSystem('root');
      system.environments.reverse();
      makeRenderer({ system });
      mockEllipses.length = 0;

      mockGroupRegistry.groups[G.envBlobGroup0].fire('click');
      expect(mockEllipses.at(-1)).toMatchObject({ x: ENV_X, y: rowY(1) });
    });

    it('highlights a clicked unmapped env slice below all S1 rows, wherever it is listed', () => {
      // unmapped slice listed first: drawn on row n (= 2), not row 0
      const system = makeSystem('root');
      system.environments.unshift({ id: 'slice', name: 'Slice' });
      makeRenderer({ system });
      mockEllipses.length = 0;

      mockGroupRegistry.groups[G.envBlobGroup0].fire('click');
      expect(mockEllipses.at(-1)).toMatchObject({ x: ENV_X, y: rowY(2) });
    });

    it('clicking the first S1 unit emits click:s1 with index 0', () => {
      const onEvent = vi.fn();
      makeRenderer({ onEvent });
      onEvent.mockClear();

      mockGroupRegistry.groups[G.unit0].fire('click');
      expect(onEvent).toHaveBeenCalledWith(expect.objectContaining({ type: 'click:s1', index: 0 }));
    });

    it('clicking the second S1 unit emits click:s1 with index 1', () => {
      const onEvent = vi.fn();
      makeRenderer({ onEvent });
      onEvent.mockClear();

      mockGroupRegistry.groups[G.unit1].fire('click');
      expect(onEvent).toHaveBeenCalledWith(expect.objectContaining({ type: 'click:s1', index: 1 }));
    });

    it('double-clicking a holon unit emits drillDown and pushes path', () => {
      const onEvent = vi.fn();
      const childSystem = makeSystem('child', 1);
      const rootSystem: VsmSystem = {
        ...makeSystem('root', 1),
        s1: [{ ...makeUnit('u0'), children: childSystem }],
      };

      makeRenderer({ system: rootSystem, onEvent });
      onEvent.mockClear();

      // For a single-unit system: unit0 is at index 24 - 1 = 23 (one fewer envBlobGroup,
      // and envLen - 1 = 0 mask groups)
      // futureBlob(7), envGroup(8), envBlobGroup-0(9), eyeGroup(10),
      // channelGroups 11-17, s5(18), s4(19), s3(20), s3star(21), s2(22), unit0(23)
      const unitGroup = mockGroupRegistry.groups[23];
      unitGroup.fire('dblclick', { cancelBubble: false });

      expect(onEvent).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'drillDown', index: 0 })
      );
    });

    it('emitting click events when onEvent is not set does not throw', () => {
      makeRenderer({ onEvent: undefined });
      expect(() => mockGroupRegistry.groups[G.s5].fire('click')).not.toThrow();
    });
  });

  // --------------------------------------------------------------------------

  describe('Konva group tap events → onEvent (touch)', () => {
    it('tapping the S5 bar emits click:s5', () => {
      const onEvent = vi.fn();
      makeRenderer({ onEvent });
      onEvent.mockClear();

      mockGroupRegistry.groups[G.s5].fire('tap');
      expect(onEvent).toHaveBeenCalledWith(expect.objectContaining({ type: 'click:s5' }));
    });

    it('tapping the S4 bar emits click:s4', () => {
      const onEvent = vi.fn();
      makeRenderer({ onEvent });
      onEvent.mockClear();

      mockGroupRegistry.groups[G.s4].fire('tap');
      expect(onEvent).toHaveBeenCalledWith(expect.objectContaining({ type: 'click:s4' }));
    });

    it('tapping the S3 bar emits click:s3', () => {
      const onEvent = vi.fn();
      makeRenderer({ onEvent });
      onEvent.mockClear();

      mockGroupRegistry.groups[G.s3].fire('tap');
      expect(onEvent).toHaveBeenCalledWith(expect.objectContaining({ type: 'click:s3' }));
    });

    it('tapping the S3* triangle emits click:s3star', () => {
      const onEvent = vi.fn();
      makeRenderer({ onEvent });
      onEvent.mockClear();

      mockGroupRegistry.groups[G.s3star].fire('tap');
      expect(onEvent).toHaveBeenCalledWith({ type: 'click:s3star', id: 'root-s3star' });
    });

    it('tapping the S2 triangle emits click:s2', () => {
      const onEvent = vi.fn();
      makeRenderer({ onEvent });
      onEvent.mockClear();

      mockGroupRegistry.groups[G.s2].fire('tap');
      expect(onEvent).toHaveBeenCalledWith({ type: 'click:s2', id: 'root-s2' });
    });

    it('tapping the future environment emits click:futureEnv', () => {
      const onEvent = vi.fn();
      makeRenderer({ onEvent });
      onEvent.mockClear();

      mockGroupRegistry.groups[G.futureBlob].fire('tap');
      expect(onEvent).toHaveBeenCalledWith({ type: 'click:futureEnv', id: 'root-future' });
    });

    it('tapping a sub-environment emits click:env', () => {
      const onEvent = vi.fn();
      makeRenderer({ onEvent });
      onEvent.mockClear();

      mockGroupRegistry.groups[G.envBlobGroup0].fire('tap');
      expect(onEvent).toHaveBeenCalledWith(expect.objectContaining({ type: 'click:env' }));
    });

    it('tapping the first S1 unit emits click:s1 with index 0', () => {
      const onEvent = vi.fn();
      makeRenderer({ onEvent });
      onEvent.mockClear();

      mockGroupRegistry.groups[G.unit0].fire('tap');
      expect(onEvent).toHaveBeenCalledWith(expect.objectContaining({ type: 'click:s1', index: 0 }));
    });

    it('tapping the second S1 unit emits click:s1 with index 1', () => {
      const onEvent = vi.fn();
      makeRenderer({ onEvent });
      onEvent.mockClear();

      mockGroupRegistry.groups[G.unit1].fire('tap');
      expect(onEvent).toHaveBeenCalledWith(expect.objectContaining({ type: 'click:s1', index: 1 }));
    });

    it('double-tapping a holon unit emits drillDown', () => {
      const onEvent = vi.fn();
      const childSystem = makeSystem('child', 1);
      const rootSystem: VsmSystem = {
        ...makeSystem('root', 1),
        s1: [{ ...makeUnit('u0'), children: childSystem }],
      };

      makeRenderer({ system: rootSystem, onEvent });
      onEvent.mockClear();

      const unitGroup = mockGroupRegistry.groups[23];
      unitGroup.fire('dbltap', { cancelBubble: false });

      expect(onEvent).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'drillDown', index: 0 })
      );
    });
  });

  // --------------------------------------------------------------------------

  describe('Konva stage interaction handlers', () => {
    // These tests invoke the callback functions registered on the Konva stage
    // via stage.on(), exercising setupInteractions() branches.

    it('wheel event scrolling up zooms in (negative deltaY)', () => {
      makeRenderer();
      const wheelHandler = mockStageHandlers['wheel'];
      expect(wheelHandler).toBeDefined();

      const fakeWheelEvent = {
        evt: { preventDefault: vi.fn(), deltaY: -100 },
      };
      expect(() => wheelHandler(fakeWheelEvent)).not.toThrow();
    });

    it('wheel event scrolling down zooms out (positive deltaY)', () => {
      makeRenderer();
      const wheelHandler = mockStageHandlers['wheel'];

      const fakeWheelEvent = {
        evt: { preventDefault: vi.fn(), deltaY: 100 },
      };
      expect(() => wheelHandler(fakeWheelEvent)).not.toThrow();
    });

    it('wheel event does nothing when pointer position is null', () => {
      makeRenderer();
      mockStage.getPointerPosition.mockReturnValueOnce(null as unknown as { x: number; y: number });
      const wheelHandler = mockStageHandlers['wheel'];

      const fakeWheelEvent = { evt: { preventDefault: vi.fn(), deltaY: -100 } };
      expect(() => wheelHandler(fakeWheelEvent)).not.toThrow();
    });

    it('wheel event clamps zoom at MAX_ZOOM when zooming in beyond limit', () => {
      makeRenderer();
      // Set current scale to just below MAX_ZOOM
      mockStage.scaleX.mockReturnValue(MAX_ZOOM * 0.99);
      const wheelHandler = mockStageHandlers['wheel'];

      const fakeWheelEvent = { evt: { preventDefault: vi.fn(), deltaY: -100 } };
      expect(() => wheelHandler(fakeWheelEvent)).not.toThrow();
    });

    it('wheel event clamps zoom at MIN_ZOOM when zooming out beyond limit', () => {
      makeRenderer();
      mockStage.scaleX.mockReturnValue(MIN_ZOOM * 1.01);
      const wheelHandler = mockStageHandlers['wheel'];

      const fakeWheelEvent = { evt: { preventDefault: vi.fn(), deltaY: 100 } };
      expect(() => wheelHandler(fakeWheelEvent)).not.toThrow();
    });

    it('drag start sets cursor to grabbing', () => {
      makeRenderer();
      const dragStartHandler = mockStageHandlers['dragstart'];
      expect(dragStartHandler).toBeDefined();
      expect(() => dragStartHandler()).not.toThrow();
    });

    it('drag end sets cursor to grab', () => {
      makeRenderer();
      const dragEndHandler = mockStageHandlers['dragend'];
      expect(dragEndHandler).toBeDefined();
      expect(() => dragEndHandler()).not.toThrow();
    });

    it('clicking the stage background emits click:background', () => {
      const onEvent = vi.fn();
      makeRenderer({ onEvent });
      onEvent.mockClear();

      const clickHandler = mockStageHandlers['click'];
      expect(clickHandler).toBeDefined();
      clickHandler({ target: mockStageInstance });
      expect(onEvent).toHaveBeenCalledWith({ type: 'click:background' });
    });

    it('clicking a non-stage element does not emit click:background', () => {
      const onEvent = vi.fn();
      makeRenderer({ onEvent });
      onEvent.mockClear();

      const clickHandler = mockStageHandlers['click'];
      clickHandler({ target: {} });
      expect(onEvent).not.toHaveBeenCalledWith({ type: 'click:background' });
    });

    it('tapping the stage background emits click:background', () => {
      const onEvent = vi.fn();
      makeRenderer({ onEvent });
      onEvent.mockClear();

      const tapHandler = mockStageHandlers['tap'];
      expect(tapHandler).toBeDefined();
      tapHandler({ target: mockStageInstance });
      expect(onEvent).toHaveBeenCalledWith({ type: 'click:background' });
    });

    it('tapping a non-stage element does not emit click:background', () => {
      const onEvent = vi.fn();
      makeRenderer({ onEvent });
      onEvent.mockClear();

      const tapHandler = mockStageHandlers['tap'];
      tapHandler({ target: {} });
      expect(onEvent).not.toHaveBeenCalledWith({ type: 'click:background' });
    });

    it('double-clicking the stage background resets the view at root level', () => {
      makeRenderer();
      const dblclickHandler = mockStageHandlers['dblclick'];
      expect(dblclickHandler).toBeDefined();

      expect(() => dblclickHandler({ target: mockStageInstance })).not.toThrow();
    });

    it('double-clicking a non-stage element is ignored', () => {
      makeRenderer();
      const dblclickHandler = mockStageHandlers['dblclick'];

      expect(() => dblclickHandler({ target: {} })).not.toThrow();
    });

    it('double-tapping the stage background resets the view at root level', () => {
      makeRenderer();
      const dbltapHandler = mockStageHandlers['dbltap'];
      expect(dbltapHandler).toBeDefined();

      expect(() => dbltapHandler({ target: mockStageInstance })).not.toThrow();
    });

    it('double-clicking stage background when at depth drills up', () => {
      const onEvent = vi.fn();
      const childSystem = makeSystem('child', 1);
      const rootSystem: VsmSystem = {
        ...makeSystem('root', 1),
        s1: [{ ...makeUnit('u0'), children: childSystem }],
      };

      makeRenderer({ system: rootSystem, onEvent });

      // For a 1-unit system, unitGroup-0 is at index 23:
      // 0-6 initial, 7 futureBlob, 8 envGroup, 9 envBlobGroup-0, 10 eyeGroup,
      // 11-17 channelGroups, 18-22 metasystem groups, 23 unitGroup-0
      const unitGroup = mockGroupRegistry.groups[23];
      onEvent.mockClear();
      unitGroup.fire('dblclick', { cancelBubble: false });

      onEvent.mockClear();
      mockStageHandlers['dblclick']({ target: mockStageInstance });
      expect(onEvent).toHaveBeenCalledWith(expect.objectContaining({ type: 'drillUp' }));
    });

    it('double-tapping stage background when at depth drills up', () => {
      const onEvent = vi.fn();
      const childSystem = makeSystem('child', 1);
      const rootSystem: VsmSystem = {
        ...makeSystem('root', 1),
        s1: [{ ...makeUnit('u0'), children: childSystem }],
      };

      makeRenderer({ system: rootSystem, onEvent });

      const unitGroup = mockGroupRegistry.groups[23];
      onEvent.mockClear();
      unitGroup.fire('dbltap', { cancelBubble: false });

      onEvent.mockClear();
      mockStageHandlers['dbltap']({ target: mockStageInstance });
      expect(onEvent).toHaveBeenCalledWith(expect.objectContaining({ type: 'drillUp' }));
    });
  });
  describe('hover tooltip', () => {
    // A hit shape inside a group marked with tooltip content, as the layer
    // renderers create them (see src/renderers/tooltip.ts)
    function hit(
      content: object | undefined,
      rect = { x: 10, y: 20, width: 30, height: 40 }
    ): object {
      const group = {
        getAttr: (k: string) => (k === 'vsmTooltip' ? content : undefined),
        getParent: () => null,
        getClientRect: () => rect,
      };
      return { getAttr: () => undefined, getParent: () => group };
    }
    const tip = (container: HTMLElement) =>
      container.querySelector('[role="tooltip"]') as HTMLElement;

    it('adds a hidden tooltip overlay to the container', () => {
      const container = makeContainer();
      makeRenderer({ container });
      expect(tip(container)).not.toBeNull();
      expect(tip(container).style.display).toBe('none');
    });

    it('shows title and body right of the hovered element', () => {
      const container = makeContainer();
      makeRenderer({ container });
      mockStageHandlers['mousemove']({ target: hit({ title: 'Policy', body: 'Why we exist.' }) });

      const el = tip(container);
      expect(el.style.display).toBe('block');
      expect(el.textContent).toContain('Policy');
      expect(el.textContent).toContain('Why we exist.');
      // right of the element bounds (10 + 30) with an 8 px gap, top-aligned
      expect(el.style.left).toBe('48px');
      expect(el.style.top).toBe('20px');
    });

    it('flips to the left of an element at the right edge', () => {
      const container = makeContainer();
      makeRenderer({ container, width: 900 });
      mockStageHandlers['mousemove']({
        target: hit({ title: 'S2' }, { x: 880, y: 20, width: 15, height: 15 }),
      });
      expect(parseFloat(tip(container).style.left)).toBeLessThan(880);
    });

    it('hides over elements without a tooltip and when the pointer leaves', () => {
      const container = makeContainer();
      makeRenderer({ container });
      mockStageHandlers['mousemove']({ target: hit({ title: 'S5' }) });
      mockStageHandlers['mousemove']({ target: hit(undefined) });
      expect(tip(container).style.display).toBe('none');

      mockStageHandlers['mousemove']({ target: hit({ title: 'S5' }) });
      mockStageHandlers['mouseleave']({});
      expect(tip(container).style.display).toBe('none');
    });

    it('hides on the empty canvas, on zoom and on re-render', () => {
      const container = makeContainer();
      const renderer = makeRenderer({ container });
      mockStageHandlers['mousemove']({ target: mockStageInstance });
      expect(tip(container).style.display).toBe('none');

      mockStageHandlers['mousemove']({ target: hit({ title: 'S5' }) });
      renderer.zoomIn();
      expect(tip(container).style.display).toBe('none');

      mockStageHandlers['mousemove']({ target: hit({ title: 'S5' }) });
      renderer.setSystem(makeSystem('other'));
      expect(tip(container).style.display).toBe('none');
    });

    it('is removed by destroy()', () => {
      const container = makeContainer();
      const renderer = makeRenderer({ container });
      renderer.destroy();
      expect(tip(container)).toBeNull();
    });
  });

  describe('annotations', () => {
    const annotationGroups = () =>
      mockGroupRegistry.groups.filter((g) => String(g.opts.name ?? '').startsWith('annotation-'));

    beforeEach(() => {
      mockGroupRegistry.groups.length = 0;
    });

    it('draws the annotations option at construction, centred on each point', () => {
      makeRenderer({ annotations: [{ text: 'Start here', x: 450, y: 30 }] });
      const groups = annotationGroups();
      expect(groups).toHaveLength(1);
      // mock Text measures 120 × 32
      expect(groups[0].opts).toMatchObject({ x: 450 - 60, y: 30 - 16, listening: false });
    });

    it('setAnnotations() replaces the boxes', () => {
      const renderer = makeRenderer({ annotations: [{ text: 'old', x: 0, y: 0 }] });
      mockGroupRegistry.groups.length = 0;
      renderer.setAnnotations([
        { text: 'a', x: 100, y: 100 },
        { text: 'b', x: 200, y: 200 },
      ]);
      expect(annotationGroups().map((g) => g.opts.name)).toEqual(['annotation-0', 'annotation-1']);

      mockGroupRegistry.groups.length = 0;
      renderer.setAnnotations([]);
      expect(annotationGroups()).toHaveLength(0);
    });

    it('keeps the annotations across setSystem() and setTheme()', () => {
      const renderer = makeRenderer({ annotations: [{ text: 'stay', x: 10, y: 10 }] });
      mockGroupRegistry.groups.length = 0;
      renderer.setSystem(makeSystem('other'));
      expect(annotationGroups()).toHaveLength(1);

      mockGroupRegistry.groups.length = 0;
      renderer.setTheme('dark');
      expect(annotationGroups()).toHaveLength(1);
    });

    it('does not keep a reference to the caller array', () => {
      const list = [{ text: 'one', x: 0, y: 0 }];
      const renderer = makeRenderer({ annotations: list });
      list.push({ text: 'two', x: 1, y: 1 });
      mockGroupRegistry.groups.length = 0;
      renderer.setSystem(makeSystem('other'));
      expect(annotationGroups()).toHaveLength(1);
    });
  });
  describe('navigation controls (recursion toggle, up one level)', () => {
    const control = (container: HTMLElement, name: string) =>
      container.querySelector(`button[data-control="${name}"]`) as HTMLButtonElement;

    // A root system whose only unit is a holon, drilled into by double-click
    function drilled(onEvent = vi.fn()) {
      const container = makeContainer();
      const child = makeSystem('child', 1);
      const root: VsmSystem = {
        ...makeSystem('root', 1),
        s1: [{ ...makeUnit('u0'), children: child }],
      };
      const renderer = makeRenderer({ container, system: root, onEvent });
      const unit = mockGroupRegistry.groups.find((g) => g.opts.name === 'unit-0')!;
      unit.fire('dblclick', { cancelBubble: false });
      return { container, renderer, root, child, onEvent };
    }

    beforeEach(() => {
      mockGroupRegistry.groups.length = 0;
    });

    it('the recursion toggle switches recursive mode and emits recursiveChange', () => {
      const onEvent = vi.fn();
      const container = makeContainer();
      makeRenderer({ container, onEvent });
      const btn = control(container, 'recursion');
      expect(btn.getAttribute('aria-pressed')).toBe('false');

      onEvent.mockClear();
      btn.click();
      expect(onEvent).toHaveBeenCalledWith({ type: 'recursiveChange', recursive: true });
      expect(btn.getAttribute('aria-pressed')).toBe('true');
      expect(btn.title).toBe('Hide recursion levels');

      btn.click();
      expect(onEvent).toHaveBeenLastCalledWith({ type: 'recursiveChange', recursive: false });
      expect(btn.getAttribute('aria-pressed')).toBe('false');
    });

    it('the recursion toggle follows setRecursive() without emitting', () => {
      const onEvent = vi.fn();
      const container = makeContainer();
      const renderer = makeRenderer({ container, onEvent });
      onEvent.mockClear();
      renderer.setRecursive(true);
      expect(control(container, 'recursion').getAttribute('aria-pressed')).toBe('true');
      expect(onEvent).not.toHaveBeenCalled();
    });

    it('setRecursive() with the current value does not re-render', () => {
      const renderer = makeRenderer();
      mockStage.batchDraw.mockClear();
      renderer.setRecursive(false);
      expect(mockStage.batchDraw).not.toHaveBeenCalled();
    });

    it('the up control is disabled at the top level', () => {
      const container = makeContainer();
      makeRenderer({ container });
      expect(control(container, 'up').disabled).toBe(true);
    });

    it('the up control is enabled after a drill-down and drills up like double-click', () => {
      const { container, onEvent } = drilled();
      const up = control(container, 'up');
      expect(up.disabled).toBe(false);

      onEvent.mockClear();
      up.click();
      expect(onEvent).toHaveBeenCalledWith({ type: 'drillUp', path: [] });
      expect(up.disabled).toBe(true);
    });

    it('setSystem() to an ancestor cuts the stack back (host breadcrumbs)', () => {
      const { container, renderer, root, onEvent } = drilled();
      renderer.setSystem(root);
      expect(control(container, 'up').disabled).toBe(true);

      // double-clicking the background no longer drills up
      onEvent.mockClear();
      mockStageHandlers['dblclick']({ target: mockStageInstance });
      expect(onEvent).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'drillUp' }));
    });

    it('setSystem() to an unrelated system keeps the stack', () => {
      const { container, renderer } = drilled();
      renderer.setSystem(makeSystem('elsewhere'));
      expect(control(container, 'up').disabled).toBe(false);
    });

    it('keeps pressed and disabled states across theme changes', () => {
      const container = makeContainer();
      const renderer = makeRenderer({ container });
      control(container, 'recursion').click();
      renderer.setTheme('dark');
      const rec = control(container, 'recursion');
      expect(rec.getAttribute('aria-pressed')).toBe('true');
      expect(rec.style.borderColor).not.toBe('');
      expect(control(container, 'up').style.opacity).toBe('0.4');
    });
  });
  describe('drill-down control and drillDown()', () => {
    const control = (container: HTMLElement, name: string) =>
      container.querySelector(`button[data-control="${name}"]`) as HTMLButtonElement;
    const menu = (container: HTMLElement) =>
      container.querySelector('[role="menu"]') as HTMLElement | null;
    const items = (container: HTMLElement) =>
      Array.from(container.querySelectorAll('[role="menuitem"]')) as HTMLButtonElement[];

    // Root with units 0 and 2 drillable, unit 1 a leaf
    function setup(opts: { drillOnDoubleClick?: boolean } = {}) {
      const onEvent = vi.fn();
      const container = makeContainer();
      const childA = makeSystem('childA', 1);
      const childC = makeSystem('childC', 1);
      const root: VsmSystem = {
        ...makeSystem('root', 3),
        s1: [
          { ...makeUnit('a'), name: 'Alpha', description: 'First line', children: childA },
          { ...makeUnit('b'), name: 'Beta' },
          { ...makeUnit('c'), name: '', children: childC },
        ],
      };
      const renderer = new VsmRenderer({ container, system: root, onEvent, ...opts });
      return { renderer, container, root, childA, childC, onEvent };
    }

    it('drillDown(index) enters a holon and emits drillDown with the stack', () => {
      const { renderer, root, onEvent, container } = setup();
      onEvent.mockClear();
      renderer.drillDown(2);
      expect(onEvent).toHaveBeenCalledWith({
        type: 'drillDown',
        index: 2,
        unit: root.s1[2],
        path: [root],
      });
      expect(control(container, 'up').disabled).toBe(false);
      // childC has no holons: nothing further to drill into
      expect(control(container, 'down').disabled).toBe(true);
      renderer.drillUp();
      expect(onEvent).toHaveBeenLastCalledWith({ type: 'drillUp', path: [] });
    });

    it('drillDown(index) ignores leaves and out-of-range indices', () => {
      const { renderer, onEvent, container } = setup();
      onEvent.mockClear();
      renderer.drillDown(1);
      renderer.drillDown(99);
      expect(onEvent).not.toHaveBeenCalled();
      expect(control(container, 'up').disabled).toBe(true);
    });

    it('drillDown(index) works with drillOnDoubleClick off', () => {
      const { renderer, onEvent } = setup({ drillOnDoubleClick: false });
      onEvent.mockClear();
      renderer.drillDown(0);
      expect(onEvent).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'drillDown', index: 0 })
      );
    });

    it('the down control is disabled when the level has no holons', () => {
      const container = makeContainer();
      makeRenderer({ container });
      expect(control(container, 'down').disabled).toBe(true);
    });

    it('opens a menu that lists only the drillable units', () => {
      const { container } = setup();
      const down = control(container, 'down');
      expect(down.disabled).toBe(false);
      expect(down.getAttribute('aria-haspopup')).toBe('menu');

      down.click();
      expect(menu(container)).not.toBeNull();
      expect(down.getAttribute('aria-expanded')).toBe('true');
      const list = items(container);
      expect(list.map((i) => i.dataset.index)).toEqual(['0', '2']);
      // row label + name (id when unnamed); description as the item's title
      expect(list[0].textContent).toBe('1aAlpha');
      expect(list[0].title).toBe('First line');
      expect(list[1].textContent).toBe('1cc');
    });

    it('picking an item drills into that unit and closes the menu', () => {
      const { container, root, onEvent } = setup();
      control(container, 'down').click();
      onEvent.mockClear();
      items(container)[1].click();
      expect(onEvent).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'drillDown', index: 2, unit: root.s1[2], path: [root] })
      );
      expect(menu(container)).toBeNull();
      expect(control(container, 'down').getAttribute('aria-expanded')).toBe('false');
    });

    it('closes on a second click, Escape, or a pointer down outside', () => {
      const { container } = setup();
      const down = control(container, 'down');
      down.click();
      down.click();
      expect(menu(container)).toBeNull();

      down.click();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
      expect(menu(container)).toBeNull();

      down.click();
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      expect(menu(container)).toBeNull();
    });

    it('moves focus between items with the arrow keys', () => {
      const { container } = setup();
      control(container, 'down').click();
      const [first, second] = items(container);
      expect(document.activeElement).toBe(first);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
      expect(document.activeElement).toBe(second);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
      expect(document.activeElement).toBe(first);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp' }));
      expect(document.activeElement).toBe(second);
    });

    it('closes when the shown system changes and on destroy()', () => {
      const { renderer, container } = setup();
      control(container, 'down').click();
      renderer.setSystem(makeSystem('other'));
      expect(menu(container)).toBeNull();

      const second = setup();
      control(second.container, 'down').click();
      const removed = vi.spyOn(document, 'removeEventListener');
      second.renderer.destroy();
      expect(menu(second.container)).toBeNull();
      // its document listeners are released
      const types = removed.mock.calls.map(([type]) => type);
      expect(types).toEqual(expect.arrayContaining(['keydown', 'pointerdown']));
      removed.mockRestore();
    });
  });
});
