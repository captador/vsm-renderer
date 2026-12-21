/**
 * VSM Renderer Demo - App Component
 *
 * Main application component that manages VSM state and renders the diagram
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { VsmRenderer, DEFAULT_RECURSION_DEPTH, S2, S5, SPINE_X, rowY } from '../src/index';
import type {
  VsmSystem,
  S1Unit,
  ChannelId,
  ChannelVisibility,
  VsmEvent,
  RendererTheme,
  VsmAnnotation,
} from '../src/index';

// ============================================================================
// Constants
// ============================================================================

const CHANNELS: ChannelId[] = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
const ALL_CHANNELS_ON = {
  a: true,
  b: true,
  c: true,
  d: true,
  e: true,
  f: true,
  g: false,
};

// ============================================================================
// Sample Data
// ============================================================================

function createS1Unit(id: string, name: string, description: string, children?: VsmSystem): S1Unit {
  return {
    id,
    name,
    description,
    operation: { id: `${id}-op` },
    management: { id: `${id}-mgmt` },
    children,
  };
}

function createSystem(name: string, s1Units: S1Unit[]): VsmSystem {
  return {
    id: name,
    name: name,
    s1: s1Units,
    metasystem: {
      s2: {
        id: `${name}-s2`,
        name: 'Cohesion',
        description: `Shared schedules and standards that keep the units of ${name} from oscillating.`,
      },
      s3: {
        id: `${name}-s3`,
        name: 'Coherence',
        description: `Allocates resources, secure synergy, and agrees targets with the units of ${name}.`,
      },
      s3star: {
        id: `${name}-s3star`,
        name: 'Audit',
        description: 'Sporadic checks of what really happens in operations.',
      },
      s4: {
        id: `${name}-s4`,
        name: 'Anticipation',
        description: 'Scans the future environment and proposes adaptations.',
      },
      s5: {
        id: `${name}-s5`,
        name: 'Identity',
        description: `Holds the identity of ${name} and balances S3 against S4.`,
      },
    },
    environments: [
      ...s1Units.map((u, i) => ({
        id: `${u.id}-env`,
        s1Id: u.id,
        name: `Env ${String.fromCharCode(97 + i)}`,
        // Shown in the blob's hover tooltip under its name
        description: `Customers, suppliers and local rules that ${u.name} deals with.`,
      })),
      {
        id: `${name}-env-unmapped`,
        s1Id: '',
        name: 'Unmapped slice',
        description: 'Part of the environment no S1 unit is responsible for yet.',
      },
    ],
    futureEnvironment: {
      id: `${name}-future`,
      name: 'Future Environment',
      description: 'Markets, technology and regulation that System 4 watches.',
    },
  };
}

// Recursion demo depth: 11 levels (0..10) so the "show all recursions" mode
// has more than the minimum 10 levels to render. Branching stays small below
// the top levels to keep the scene graph light.
const DEMO_RECURSION_DEPTH = 10;

function createNestedVSM(depth: number = 0, unitCount: number = 3): VsmSystem {
  const units: S1Unit[] = [];
  for (let i = 0; i < unitCount; i++) {
    const letter = String.fromCharCode(97 + i);
    const unitName =
      depth === 0 ? `Operations Unit ${letter.toUpperCase()}` : `Sub-Unit ${letter.toUpperCase()}`;
    // Shown in the unit's hover tooltip under its name
    const description =
      depth === 0
        ? `Produces and delivers product line ${letter.toUpperCase()} to its own customers.`
        : `Part of the operations of Level-${depth}; viable on its own.`;
    const nestedVSM =
      depth < DEMO_RECURSION_DEPTH ? createNestedVSM(depth + 1, depth === 0 ? 2 : 1) : undefined;
    units.push(createS1Unit(`${letter}-${depth}`, unitName, description, nestedVSM));
  }
  return createSystem(`Level-${depth}`, units);
}

const initialSystem: VsmSystem = createNestedVSM(0, 3);

// Theme is set on <html data-theme> by the inline script in index.html before
// first paint (saved choice, else OS preference).
const initialTheme: RendererTheme =
  document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';

// Instructions shown with setAnnotations(): the host gives text and the box
// centre in diagram coordinates (here placed via the exported layout
// constants); the renderer sizes and styles the boxes.
const INSTRUCTIONS: VsmAnnotation[] = [
  { text: 'Hover any element for details', x: SPINE_X, y: S5.y - 20 },
  {
    text: 'Click any element to select it.\nDouble-click a unit with [+] to drill into its own VSM.',
    x: S2.cx - 40,
    y: rowY(2) + 90,
  },
];

// ============================================================================
// Info Panel Copy
// ============================================================================

const INFO_COPY: Record<string, { title: string; description: string }> = {
  s5: {
    title: 'System 5 — Policy & Identity',
    description:
      'The ultimate authority and identity. Sets policy, holds the ethos, and balances the present (System 3) against the future (System 4).',
  },
  s4: {
    title: 'System 4 — Intelligence',
    description:
      'Looks outside and ahead: scans the environment, models possible futures, and adapts.',
  },
  s3: {
    title: 'System 3 — Control',
    description:
      'Runs the whole System 1 complex here and now. Allocates resources, sets targets, drives synergy.',
  },
  s3star: {
    title: 'System 3* — Audit',
    description:
      'A sporadic, direct probe into operations that BYPASSES the command line to verify ground truth.',
  },
  s2: {
    title: 'System 2 — Coordination',
    description:
      'Damps oscillation and conflict between System 1 units via shared standards and anti-interference rules.',
  },
  s1: {
    title: 'System 1 — Operational Unit',
    description:
      'A primary, value-producing unit. Each System 1 is a complete viable system with operation and management.',
  },
  env: {
    title: 'Local Environment',
    description:
      'The specific environment of one operational unit — customers, suppliers, local constraints.',
  },
  futureEnv: {
    title: 'Future Environment',
    description:
      'The wider, future-facing environment that System 4 scans — markets, technology, regulation.',
  },
  a: {
    title: 'Channel a',
    description: 'Environmental overlaps between units.',
  },
  b: { title: 'Channel b', description: 'System 3* audit lines.' },
  c: {
    title: 'Channel c',
    description: 'Operational dependencies (wavy lines).',
  },
  d: { title: 'Channel d', description: 'Resource bargain (right red line).' },
  e: { title: 'Channel e', description: 'Command (left red line).' },
  f: { title: 'Channel f', description: 'System 2 coordination (amber line).' },
  g: { title: 'Channel g', description: 'Algedonic bypass (dashed magenta).' },
};

// ============================================================================
// App Component
// ============================================================================

const App: React.FC = () => {
  const canvasRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<VsmRenderer | null>(null);
  const onEventRef = useRef<(event: VsmEvent) => void>(null!);
  const [navStack, setNavStack] = useState<VsmSystem[]>([initialSystem]);
  const [sidebarOpen, setSidebarOpen] = useState(() => window.innerWidth >= 768);
  const [theme, setTheme] = useState<RendererTheme>(initialTheme);
  const [channels, setChannels] = useState<ChannelVisibility>(ALL_CHANNELS_ON);
  const [recursive, setRecursive] = useState(false);
  const [showInstructions, setShowInstructions] = useState(true);
  // Levels drawn inside each holon in recursive mode (library default: 10)
  const [recursionDepth, setRecursionDepth] = useState(
    Math.min(DEFAULT_RECURSION_DEPTH, DEMO_RECURSION_DEPTH)
  );
  const [selectedElement, setSelectedElement] = useState<{
    type: string;
    id: string;
    name?: string;
    index?: number;
    /** Holon names from the shown system down to the element (nested clicks). */
    holons?: string[];
  } | null>(null);

  const currentSystem = navStack[navStack.length - 1];
  const hasParent = navStack.length > 1;

  const handleVsmEvent = useCallback(
    (event: VsmEvent) => {
      // In recursive mode elements inside holons are clickable too: holonPath
      // tells which (nested) system the element belongs to.
      const holonPath = 'holonPath' in event ? event.holonPath : undefined;
      const system = holonPath?.length
        ? holonPath[holonPath.length - 1].unit.children!
        : currentSystem;
      const metasystem = system.metasystem;
      const holons = holonPath?.length ? holonPath.map((s) => s.unit.name) : undefined;
      switch (event.type) {
        case 'ready':
          // Ready event - no action needed for demo
          break;
        case 'click:s5':
          setSelectedElement({
            type: 's5',
            id: metasystem.s5.id,
            name: metasystem.s5.name,
            holons,
          });
          break;
        case 'click:s4':
          setSelectedElement({
            type: 's4',
            id: metasystem.s4.id,
            name: metasystem.s4.name,
            holons,
          });
          break;
        case 'click:s3':
          setSelectedElement({
            type: 's3',
            id: metasystem.s3.id,
            name: metasystem.s3.name,
            holons,
          });
          break;
        case 'click:s3star':
          setSelectedElement({
            type: 's3star',
            id: metasystem.s3star.id,
            name: metasystem.s3star.name,
            holons,
          });
          break;
        case 'click:s2':
          setSelectedElement({
            type: 's2',
            id: metasystem.s2.id,
            name: metasystem.s2.name,
            holons,
          });
          break;
        case 'select':
          break;
        case 'click:futureEnv':
          setSelectedElement({
            type: 'futureEnv',
            id: currentSystem.futureEnvironment.id,
            name: currentSystem.futureEnvironment.name,
          });
          break;
        case 'click:s1':
          setSelectedElement({
            type: 's1',
            id: event.unit.id,
            name: event.unit.name,
            index: event.index,
            holons,
          });
          break;
        case 'click:env':
          setSelectedElement({
            type: 'env',
            id: event.env.id,
            name: event.env.name,
            index: event.index,
          });
          break;
        case 'click:channel':
          setChannels((prev) => ({
            ...prev,
            [event.channel]: !prev[event.channel],
          }));
          break;
        case 'drillDown':
          // event.path holds every level above the new one — several when a
          // holon nested in other holons was double-clicked (recursive mode)
          if (event.unit.children) {
            setNavStack([...event.path, event.unit.children]);
          }
          break;
        case 'recursiveChange':
          // toggled with the control next to the zoom buttons (e.g. in fullscreen)
          setRecursive(event.recursive);
          break;
        case 'drillUp':
          if (hasParent) {
            setNavStack(navStack.slice(0, -1));
          }
          break;
      }
    },
    [currentSystem, navStack, hasParent]
  );

  // Keep the ref pointing at the latest handler so the renderer never needs
  // to be recreated just because navStack (and therefore handleVsmEvent) changed.
  onEventRef.current = handleVsmEvent;

  // Initialize renderer once on mount. The stable onEvent wrapper reads the
  // current handleVsmEvent via ref, preserving the renderer's internal _path
  // across navigations (required for dblclick/dbltap-to-drill-up to work).
  useEffect(() => {
    if (!canvasRef.current) return;
    const renderer = new VsmRenderer({
      container: canvasRef.current,
      system: initialSystem,
      channels: ALL_CHANNELS_ON,
      onEvent: (e) => onEventRef.current(e),
      width: 900,
      height: 1100,
      theme: initialTheme,
      annotations: INSTRUCTIONS,
    });
    rendererRef.current = renderer;
    return () => {
      renderer.destroy();
      rendererRef.current = null;
    };
  }, []);

  // Update renderer when system or navigation depth changes
  useEffect(() => {
    rendererRef.current?.setSystem(currentSystem);
    // The level label is the name of the S1 unit we drilled into (second-to-last
    // nav stack entry's S1 unit name). At root depth there is no parent unit.
    if (navStack.length > 1) {
      const parentSystem = navStack[navStack.length - 2];
      const parentUnit = parentSystem.s1.find((u) => u.children === currentSystem);
      rendererRef.current?.setLevelLabel(parentUnit?.name ?? currentSystem.name);
    } else {
      rendererRef.current?.setLevelLabel(null);
    }
  }, [currentSystem, navStack]);

  // Update renderer when channels change
  useEffect(() => {
    rendererRef.current?.setChannels(channels);
  }, [channels]);

  // Toggle "show all recursion levels at once" with re-rendering. Enabling
  // recursive mode also switches on infinite zoom automatically, so deep
  // nesting levels can be reached by zooming in.
  useEffect(() => {
    rendererRef.current?.setRecursive(recursive);
  }, [recursive]);

  // Host-supplied instruction boxes on the canvas
  useEffect(() => {
    rendererRef.current?.setAnnotations(showInstructions ? INSTRUCTIONS : []);
  }, [showInstructions]);

  // How many nested levels are drawn inside each holon in recursive mode
  useEffect(() => {
    rendererRef.current?.setRecursionDepth(recursionDepth);
  }, [recursionDepth]);

  // Apply theme to the page chrome and the diagram itself
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem('vsm-demo-theme', theme);
    } catch {
      // storage unavailable (private mode) — session-only theme
    }
    rendererRef.current?.setTheme(theme);
  }, [theme]);

  const handleToggleTheme = useCallback(() => {
    setTheme((t) => (t === 'dark' ? 'light' : 'dark'));
  }, []);

  const handleReset = useCallback(() => {
    setNavStack([initialSystem]);
    setSelectedElement(null);
  }, []);

  const handleUp = useCallback(() => {
    if (hasParent) {
      setNavStack(navStack.slice(0, -1));
      setSelectedElement(null);
    }
  }, [hasParent, navStack]);

  const handleNavigateTo = useCallback(
    (index: number) => {
      setNavStack(navStack.slice(0, index + 1));
      setSelectedElement(null);
    },
    [navStack]
  );

  const handleToggleChannel = useCallback((channel: ChannelId) => {
    setChannels((prev) => ({ ...prev, [channel]: !prev[channel] }));
  }, []);

  const handleToggleRecursive = useCallback(() => {
    setRecursive((v) => !v);
  }, []);

  const handleToggleAllChannels = useCallback(() => {
    const allOn = Object.values(channels).every((v) => v);
    const newState = !allOn;
    setChannels({
      a: newState,
      b: newState,
      c: newState,
      d: newState,
      e: newState,
      f: newState,
      g: newState,
    });
  }, [channels]);

  const renderBreadcrumb = () => {
    const items = navStack.map((system, index) => (
      <React.Fragment key={system.metasystem.s5.id || index}>
        {index > 0 && <span className="breadcrumb-sep">▸</span>}
        <div
          className={`breadcrumb-chip ${index === navStack.length - 1 ? 'current' : ''}`}
          onClick={() => handleNavigateTo(index)}
        >
          {system.name || `Level ${index}`}
        </div>
      </React.Fragment>
    ));

    if (hasParent) {
      items.push(
        <React.Fragment key="parent-link">
          <span className="breadcrumb-sep">▸</span>
          <div className="breadcrumb-chip" onClick={handleUp}>
            {currentSystem.s1.length} S1 Units
          </div>
        </React.Fragment>
      );
    }

    return <>{items}</>;
  };

  const renderChannelButtons = () => (
    <>
      {CHANNELS.map((channel) => (
        <button
          key={channel}
          className={`channel-btn ${channels[channel] ? 'on' : ''}`}
          onClick={() => handleToggleChannel(channel)}
        >
          Channel {channel.toUpperCase()}
        </button>
      ))}
    </>
  );

  const renderInfoPanel = () => {
    if (!selectedElement) {
      return <p>Click on any element in the diagram to see its details.</p>;
    }

    const info = INFO_COPY[selectedElement.type] || {
      title: selectedElement.name || selectedElement.type,
      description: `Element: ${selectedElement.type}`,
    };

    return (
      <>
        <h4>{info.title}</h4>
        <p>{info.description}</p>
        <p>
          <small>
            ID: {selectedElement.id}
            {selectedElement.holons && (
              <>
                <br />
                In holon: {selectedElement.holons.join(' ▸ ')}
              </>
            )}
            {selectedElement.name && (
              <>
                <br />
                Name: {selectedElement.name}
              </>
            )}
          </small>
        </p>
        {selectedElement.type === 's1' &&
          !selectedElement.holons &&
          selectedElement.index !== undefined &&
          renderS1DrillDown(selectedElement.index)}
      </>
    );
  };

  const renderS1DrillDown = (index: number) => {
    const unit = currentSystem.s1[index];
    if (!unit?.children) return null;

    return (
      <div className="actions">
        <button
          className="btn primary"
          onClick={() => setNavStack([...navStack, unit.children!])}
          disabled={!unit.children}
        >
          Drill Down
        </button>
      </div>
    );
  };

  return (
    <>
      <div className="header">
        <h1>VSM Renderer Demo</h1>
        <div className="header-actions">
          <button className="theme-toggle" onClick={handleToggleTheme}>
            {theme === 'dark' ? 'Light theme' : 'Dark theme'}
          </button>
          <button className="sidebar-toggle" onClick={() => setSidebarOpen((v) => !v)}>
            {sidebarOpen ? '▶' : '◀'}
          </button>
        </div>
      </div>
      <div className="main">
        <div className="canvas-container">
          <div ref={canvasRef} />
        </div>
        <aside className={`sidebar${sidebarOpen ? '' : ' collapsed'}`}>
          <div className="section">
            <h3>Navigation</h3>
            <div className="breadcrumb">{renderBreadcrumb()}</div>
            <div className="actions">
              <button className="btn primary" onClick={handleReset}>
                Reset to Root
              </button>
              <button className="btn" onClick={handleUp} disabled={!hasParent}>
                Up
              </button>
            </div>
          </div>
          <div className="section">
            <h3>Recursion</h3>
            <button
              className={`channel-btn ${recursive ? 'on' : ''}`}
              onClick={handleToggleRecursive}
            >
              {recursive ? 'Hide' : 'Show'} all recursion levels
            </button>
            <label className={`depth-control ${recursive ? '' : 'disabled'}`}>
              <span>Depth</span>
              <input
                type="range"
                min={1}
                max={DEMO_RECURSION_DEPTH}
                step={1}
                value={recursionDepth}
                disabled={!recursive}
                onChange={(e) => setRecursionDepth(Number(e.target.value))}
                aria-label="Recursion depth"
              />
              <output>{recursionDepth}</output>
            </label>
            {recursive && (
              <p className="hint">
                {recursionDepth} of {DEMO_RECURSION_DEPTH} nested levels render at once inside each
                holon (<code>setRecursionDepth()</code>). Infinite zoom is on — scroll or use + to
                zoom into nested S1 levels. Click any unit, bar or ▽/△ marker inside a holon to
                select it (the event carries <code>holonPath</code>); double-click a unit to drill
                in.
              </p>
            )}
          </div>
          <div className="section">
            <h3>Instructions</h3>
            <button
              className={`channel-btn ${showInstructions ? 'on' : ''}`}
              onClick={() => setShowInstructions((v) => !v)}
            >
              {showInstructions ? 'Hide' : 'Show'} instructions
            </button>
            <p className="hint">
              Text boxes from <code>setAnnotations()</code>: the host gives text and centre; the
              renderer sizes and styles them.
            </p>
          </div>
          <div className="section">
            <h3>Channels</h3>
            <div className="channel-buttons">{renderChannelButtons()}</div>
            <button className="btn" onClick={handleToggleAllChannels}>
              {Object.values(channels).every((v) => v) ? 'Hide All' : 'Show All'}
            </button>
          </div>
          <div className="section">
            <h3>Selected Element</h3>
            <div className="info-panel">{renderInfoPanel()}</div>
          </div>
        </aside>
      </div>
    </>
  );
};

export default App;
