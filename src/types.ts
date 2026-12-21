/**
 * VSM Renderer — Type Definitions
 *
 * All types are exported from the package root so consumers can import them
 * directly:
 * ```typescript
 * import type { VsmSystem, VsmEvent, VsmRendererOptions } from 'vsm-renderer';
 * ```
 */

import type { RendererTheme } from './utils/palette';

// ============================================================================
// Core data types
// ============================================================================

/** Operational process node of an S1 unit. */
export interface S1Operation {
  id: string;
}

/** Management function node of an S1 unit. */
export interface S1Management {
  id: string;
}

/**
 * A System 1 (operational) unit in the VSM.
 *
 * Each unit has an `operation` (the value-producing process) and a
 * `management` (the local governor). When `children` is present the unit is
 * a _holon_ — it contains its own complete VSM that can be navigated into.
 * Holons are rendered with a thicker border to signal drillability.
 */
export interface S1Unit {
  id: string;
  /**
   * Display name shown inside the management square (truncated with "…" if
   * too long) and, in full, as the title of the unit's hover tooltip.
   */
  name: string;
  /** Longer text shown in the unit's hover tooltip under its name. */
  description?: string;
  operation: S1Operation;
  management: S1Management;
  /** Nested VSM — present when this unit is itself a viable system (holon). */
  children?: VsmSystem;
}

/**
 * One metasystem function (S2, S3, S3\*, S4 or S5).
 *
 * `name` is drawn on the diagram — inside the S5/S4/S3 bar next to its
 * number, or as a caption to the right of the S3\* ▽ / S2 △ triangle — and
 * heads the hover tooltip; `description` is shown in the tooltip under it.
 * Both are optional: without them the element shows only its number and has
 * no tooltip.
 */
export interface MetasystemNode {
  id: string;
  /** Display name (truncated with "…" on the diagram when too long; full in the tooltip). */
  name?: string;
  /** Longer text shown in the hover tooltip. */
  description?: string;
}

/**
 * The five metasystem functions. All five are required at every recursion level.
 */
export interface Metasystem {
  s2: MetasystemNode;
  s3: MetasystemNode;
  s3star: MetasystemNode;
  s4: MetasystemNode;
  s5: MetasystemNode;
}

/**
 * A sub-environment blob — the local context of a single S1 unit.
 *
 * The blob is **mapped** only when `s1Id` references an existing S1 unit id;
 * it is then rendered on that unit's row with eye-loops to it. Blobs without
 * a valid `s1Id` are not-mapped complexity slices: rendered below all S1 rows
 * with a distinct "?" style and no S1 connections. The mapping affects only
 * the environment and its eye-loops: channels b–g reach every S1 unit, mapped
 * or not.
 */
export interface EnvBlob {
  id: string;
  /** ID of the S1 unit this environment belongs to. Required for a mapped blob; omit/empty for not-mapped slices. */
  s1Id?: string;
  /**
   * Label drawn on the blob (truncated with "…") and title of its hover
   * tooltip. A mapped blob shows the id when it is empty; a not-mapped slice
   * shows its "?" marker with the name under it, or the marker alone.
   */
  name?: string;
  /** Longer text shown in the blob's hover tooltip under its name. */
  description?: string;
}

/** The future environment blob scanned by System 4. */
export interface FutureEnvironment {
  id: string;
  /** Title of the blob's hover tooltip (nothing is drawn on the blob itself). */
  name?: string;
  /** Longer text shown in the blob's hover tooltip under its name. */
  description?: string;
}

/**
 * A complete Viable System at one recursion level.
 *
 * Construct a recursive VSM by setting `S1Unit.children` to another
 * `VsmSystem`. Every level must have at least one S1 unit.
 *
 * @example
 * ```typescript
 * const system: VsmSystem = {
 *   id: 'org',
 *   name: 'My Organisation',
 *   s1: [
 *     { id: 'unit-a', name: 'Division A', operation: { id: 'op-a' }, management: { id: 'mgmt-a' } },
 *   ],
 *   metasystem: {
 *     s2: { id: 's2', name: 'Coordination' },
 *     s3: { id: 's3', name: 'Control' },
 *     s3star: { id: 's3star', name: 'Audit' },
 *     s4: { id: 's4', name: 'Intelligence' },
 *     s5: { id: 's5', name: 'Policy' },
 *   },
 *   environments: [{ id: 'env-a', s1Id: 'unit-a', name: 'Market A' }],
 *   futureEnvironment: { id: 'future', name: 'Future Environment' },
 * };
 * ```
 */
export interface VsmSystem {
  id: string;
  name: string;
  /** One or more operational units. Length N determines diagram height. */
  s1: S1Unit[];
  metasystem: Metasystem;
  /**
   * Environment blobs. Mapping to S1 units is explicit via each blob's
   * `s1Id` — a blob renders on its S1 unit's row with eye-loops only when
   * mapped. The array may contain blobs without a valid `s1Id`; those are
   * rendered below all S1 rows as **not-mapped complexity slices** (distinct
   * style, "?" marker, no eye-loops), signalling environments whose S1
   * mapping has not been done yet.
   */
  environments: EnvBlob[];
  futureEnvironment: FutureEnvironment;
}

// ============================================================================
// Annotations
// ============================================================================

/**
 * A text box drawn on the diagram — an instruction, hint or note supplied by
 * the host. The host says what to show and where; the renderer decides how:
 * font, padding, border and colors are fixed by the library (and follow the
 * theme), and the box is sized to fit the text — lines longer than
 * `ANNOTATION_MAX_WIDTH` wrap at word boundaries, `\n` starts a new line.
 *
 * Coordinates are diagram coordinates, the same space as the exported layout
 * constants (`S5`, `S2`, `CIRCLE_X`, `rowY(i)`, …; canvas viewBox
 * 0 0 900 1100), so a box can be placed relative to any element and pans and
 * zooms with the diagram. Boxes are drawn above the diagram and do not catch
 * pointer events, so the elements under them stay clickable.
 */
export interface VsmAnnotation {
  /** Text to show. */
  text: string;
  /** X of the box centre, diagram coordinates. */
  x: number;
  /** Y of the box centre, diagram coordinates. */
  y: number;
}

// ============================================================================
// Channels
// ============================================================================

/**
 * Channel identifiers:
 * - `a` Environmental overlaps (darker grey mask on the blob intersection)
 * - `b` S3\* audit lines (red, to S1 ops only)
 * - `c` Operational dependencies (wavy lines between adjacent S1 ops)
 * - `d` Resource bargain (right red vertical + rungs to S1 mgmt)
 * - `e` Command / intervention (left red vertical)
 * - `f` S2 coordination (amber vertical + rungs to both S1 mgmt and ops)
 * - `g` Algedonic bypass (dashed magenta, S1 ops → S5; default hidden)
 */
export type ChannelId = 'a' | 'b' | 'c' | 'd' | 'e' | 'f' | 'g';

/** Map of channel ID → visibility flag. */
export type ChannelVisibility = Record<ChannelId, boolean>;

// ============================================================================
// Events
// ============================================================================

/**
 * One step down the holon hierarchy: the S1 unit at `index` of its system's
 * `s1` array. The unit is a holon — its `children` system is the next level.
 */
export interface HolonPathStep {
  index: number;
  unit: S1Unit;
}

/**
 * Where an element clicked inside a filled holon (recursive mode) lives: the
 * chain of holons from the rendered system down to the system the element
 * belongs to, outermost first. The element's system is
 * `holonPath[holonPath.length - 1].unit.children`.
 *
 * Absent on events of top-level elements, so hosts that never enable
 * recursive mode see no change.
 */
export type HolonPath = HolonPathStep[];

/**
 * Discriminated union of all events emitted by the renderer via `onEvent`.
 *
 * Switch on `event.type` to handle each case:
 * ```typescript
 * onEvent={(event) => {
 *   switch (event.type) {
 *     case 'click:s1':
 *       if (event.unit.children) renderer.setSystem(event.unit.children);
 *       break;
 *     case 'click:s5':
 *       showPanel('s5');
 *       break;
 *     case 'ready':
 *       console.log('Renderer ready');
 *       break;
 *   }
 * }}
 * ```
 *
 * In recursive mode the S1 units, the S5/S4/S3 bars and the S3* / S2 markers
 * inside filled holons are clickable too: their events have the same types
 * and additionally carry {@link HolonPath | `holonPath`}, which tells which
 * holon (at any depth) the element belongs to. `index` and `id` are then
 * relative to that holon's system.
 */
export type VsmEvent =
  // Metasystem single clicks — carry the node id for direct lookup
  | { type: 'click:s5'; id: string; holonPath?: HolonPath }
  | { type: 'click:s4'; id: string; holonPath?: HolonPath }
  | { type: 'click:s3'; id: string; holonPath?: HolonPath }
  | { type: 'click:s3star'; id: string; holonPath?: HolonPath }
  | { type: 'click:s2'; id: string; holonPath?: HolonPath }
  // Metasystem double clicks
  | { type: 'dblclick:s5'; id: string; holonPath?: HolonPath }
  | { type: 'dblclick:s4'; id: string; holonPath?: HolonPath }
  | { type: 'dblclick:s3'; id: string; holonPath?: HolonPath }
  | { type: 'dblclick:s3star'; id: string; holonPath?: HolonPath }
  | { type: 'dblclick:s2'; id: string; holonPath?: HolonPath }
  // Environment clicks
  | { type: 'click:futureEnv'; id: string }
  | { type: 'dblclick:futureEnv'; id: string }
  /** Fired when an S1 unit (op circle or mgmt square) is clicked. */
  | { type: 'click:s1'; index: number; unit: S1Unit; holonPath?: HolonPath }
  /** Fired when an S1 unit is double-clicked. */
  | { type: 'dblclick:s1'; index: number; unit: S1Unit; holonPath?: HolonPath }
  /** Fired when a sub-environment blob is clicked. */
  | { type: 'click:env'; index: number; env: EnvBlob }
  /** Fired when a sub-environment blob is double-clicked. */
  | { type: 'dblclick:env'; index: number; env: EnvBlob }
  | { type: 'click:channel'; channel: ChannelId }
  // Canvas background
  /** Fired when the user clicks empty canvas space (not on any element). */
  | { type: 'click:background' }
  /** Fired when the user double-clicks empty canvas space. */
  | { type: 'dblclick:background' }
  // Navigation (managed by host; renderer responds to setSystem calls)
  /**
   * A holon was double-clicked and the renderer drilled into it (unless
   * `drillOnDoubleClick` is off). `path` is the breadcrumb stack after the
   * transition; `holonPath` is set when the holon was nested inside another
   * one (recursive mode).
   */
  | {
      type: 'drillDown';
      index: number;
      unit: S1Unit;
      path: VsmSystem[];
      holonPath?: HolonPath;
    }
  | { type: 'drillUp'; path: VsmSystem[] }
  /**
   * The user toggled recursive mode with the built-in control (next to the
   * zoom buttons); `recursive` is the new state. Not emitted by
   * {@link VsmRenderer.setRecursive} — lets a host keep its own toggle in sync.
   */
  | { type: 'recursiveChange'; recursive: boolean }
  // Lifecycle
  /** Fired once after the renderer is fully initialised. */
  | { type: 'ready' }
  // Internal
  | {
      type: 'select';
      elementType: 's5' | 's4' | 's3' | 's3star' | 's2' | 'futureEnv';
    }
  | { type: 'select'; elementType: 's1'; index: number; unit: S1Unit }
  | { type: 'select'; elementType: 'env'; index: number };

// ============================================================================
// Renderer options
// ============================================================================

/**
 * Options passed to `new VsmRenderer(options)`.
 *
 * `container`, `system`, and `onEvent` are required at construction time even
 * though they are typed as optional here (the constructor intersection type
 * enforces them).
 */
export interface VsmRendererOptions {
  /** DOM element or CSS selector string for the canvas container. */
  container?: HTMLElement | string;
  /** Initial VSM data tree to render. */
  system?: VsmSystem;
  /**
   * Initial channel visibility. Omitted channels default to `true` except `g`
   * (algedonic bypass) which defaults to `false`.
   */
  channels?: Partial<ChannelVisibility>;
  /**
   * Event callback fired for every user interaction and lifecycle event.
   * See {@link VsmEvent} for the full discriminated union.
   */
  onEvent?: (event: VsmEvent) => void;
  /** Canvas width in pixels. Default: `900`. */
  width?: number;
  /** Canvas height in pixels. Default: `1100`. */
  height?: number;
  /**
   * Optional context label shown above the system name — typically the name
   * of the S1 unit that was drilled into. Update it with
   * {@link VsmRenderer.setLevelLabel} on every navigation step.
   *
   * When provided the overlay shows two lines:
   * - primary (bold navy): this label
   * - secondary (small grey): `system.name`
   *
   * When omitted only `system.name` is shown.
   */
  levelLabel?: string;
  /**
   * Color theme for the diagram. `'light'` (default) uses the palette as-is;
   * `'dark'` swaps the colors that are unreadable on a dark canvas (navy
   * connectors, unit labels, amplifier arrows) for lighter variants. The
   * stage itself is transparent, so the host page background shows through —
   * set it to a dark color for dark mode. Change at runtime with
   * {@link VsmRenderer.setTheme}.
   */
  theme?: RendererTheme;
  /**
   * When `true`, the renderer observes its container with a `ResizeObserver`
   * and calls {@link VsmRenderer.resize} automatically whenever the container
   * changes size (window resize, fullscreen, sidebar collapse). Default
   * `false` — call {@link VsmRenderer.resize} yourself from your own
   * observer if you need custom behavior. The observer is disconnected by
   * {@link VsmRenderer.destroy}.
   */
  autoResize?: boolean;
  /**
   * When `true`, every holon (an S1 unit with `children`) is rendered filled
   * with its nested VSM at once, instead of only via drill-down: its op
   * circle holds the child system's S1 units (recursively, so all recursion
   * levels are visible simultaneously) and its management box — rotated 45°
   * on the circle's axis — holds the child metasystem (S5/S4/S3 bars), with
   * S3* and S2 markers in the gap between them. Every level is drawn with the
   * same holon shape; holon interiors are drawn only once they are large
   * enough on the physical screen (device pixels) and near the viewport, so
   * the cost follows what is visible. Default `false`. Change at runtime with
   * {@link VsmRenderer.setRecursive}. Enabling recursive mode also enables
   * infinite zoom (unless `infiniteZoom` was set explicitly), because deep
   * nesting levels are sub-pixel at the default `MAX_ZOOM` clamp.
   */
  recursive?: boolean;
  /**
   * How many recursion levels are rendered inside each holon when
   * {@link recursive} is on. Default `Infinity` — the whole tree; levels are
   * laid out and drawn only as they become visible, so deep or large trees
   * stay cheap. Pass a number to show fewer levels.
   * Change at runtime with {@link VsmRenderer.setRecursionDepth}.
   */
  recursionDepth?: number;
  /**
   * When `true`, zoom is effectively unbounded: {@link VsmRenderer.zoomIn} /
   * {@link VsmRenderer.zoomOut} and the mouse wheel are no longer clamped to
   * `MIN_ZOOM`/`MAX_ZOOM` (they are only kept within a numerically safe
   * range). Needed to zoom into deeply nested recursion levels shown by
   * {@link recursive}. Default `false`. Change at runtime with
   * {@link VsmRenderer.setInfiniteZoom}.
   */
  infiniteZoom?: boolean;
  /**
   * When `true` (default), double-clicking a holon drills into it: the
   * renderer switches to `unit.children` and emits `drillDown`. Set `false`
   * to keep the rendered system in place — e.g. a host that shows the whole
   * hierarchy in recursive mode and uses double-click for its own purposes;
   * `dblclick:s1` is still emitted. Change at runtime with
   * {@link VsmRenderer.setDrillOnDoubleClick}.
   */
  drillOnDoubleClick?: boolean;
  /**
   * Text boxes (instructions, hints, notes) drawn on top of the diagram, each
   * centred on its `x`/`y` in diagram coordinates and sized by the renderer
   * to fit its text. They stay across {@link VsmRenderer.setSystem} calls.
   * Default none. Change at runtime with {@link VsmRenderer.setAnnotations}.
   */
  annotations?: VsmAnnotation[];
}
