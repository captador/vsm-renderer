/**
 * VSM Renderer - Main Renderer Class
 *
 * Konva-based rendering library for Viable System Model diagrams
 * Implements the NOTATION.md specification precisely
 *
 * Integrates modular component renderers for maintainability
 */

import Konva from 'konva';
import {
  VsmSystem,
  VsmEvent,
  ChannelId,
  ChannelVisibility,
  VsmRendererOptions,
  VsmAnnotation,
  HolonPath,
  S1Unit,
} from './types';
import { COLORS, getColors, type Palette, type RendererTheme } from './utils/palette';
import {
  CANVAS_WIDTH,
  CANVAS_HEIGHT,
  MAX_ZOOM,
  MIN_ZOOM,
  MAX_INF_ZOOM,
  MIN_INF_ZOOM,
  DEFAULT_RECURSION_DEPTH,
  rowY,
  envRows,
  S5,
  S4,
  S3,
  S3STAR,
  S2,
  ENV_X,
  SPINE_X,
  layoutUnits,
  placeHolonPath,
  composeSimilarity,
  IDENTITY,
  type Pt,
  type Similarity,
  type UnitGlyph,
  type Viewport,
} from './layout';
import { renderEnvironmentLayer } from './renderers/EnvironmentRenderer';
import { renderChannelLayer } from './renderers/ChannelRenderer';
import { renderMetasystemLayer } from './renderers/MetasystemRenderer';
import { renderUnitsLayer } from './renderers/UnitsRenderer';
import { updateHolonDetail, groupTransform, type HolonView } from './renderers/RecursionRenderer';
import { renderTopLayer } from './renderers/TopLayerRenderer';
import { renderAnnotationLayer } from './renderers/AnnotationRenderer';
import { findTooltip, tooltipAnchorRect, type TooltipContent } from './renderers/tooltip';

// ============================================================================
// Controls widget icon SVGs
// ============================================================================

const ICON_ZOOM_IN = `<svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="8.5" cy="8.5" r="6.5"/><line x1="8.5" y1="5.5" x2="8.5" y2="11.5"/><line x1="5.5" y1="8.5" x2="11.5" y2="8.5"/><line x1="13.5" y1="13.5" x2="18" y2="18"/></svg>`;
const ICON_ZOOM_OUT = `<svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="8.5" cy="8.5" r="6.5"/><line x1="5.5" y1="8.5" x2="11.5" y2="8.5"/><line x1="13.5" y1="13.5" x2="18" y2="18"/></svg>`;
const ICON_FULLSCREEN = `<svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="2,7 2,2 7,2"/><polyline points="13,2 18,2 18,7"/><polyline points="2,13 2,18 7,18"/><polyline points="18,13 18,18 13,18"/></svg>`;
// Recursion levels: stacked layers
const ICON_RECURSION = `<svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="10,2 18,6 10,10 2,6"/><polyline points="2,10 10,14 18,10"/><polyline points="2,14 10,18 18,14"/></svg>`;
// Up one level: corner arrow pointing up
const ICON_LEVEL_UP = `<svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="12,7.5 7.5,3 3,7.5"/><path d="M17 17h-5.8a3.7 3.7 0 0 1-3.7-3.7V3"/></svg>`;
// Down into a unit: corner arrow pointing down (mirror of ICON_LEVEL_UP)
const ICON_LEVEL_DOWN = `<svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="12,12.5 7.5,17 3,12.5"/><path d="M17 3h-5.8a3.7 3.7 0 0 0-3.7 3.7V17"/></svg>`;
const ICON_FULLSCREEN_EXIT = `<svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="7,2 7,7 2,7"/><polyline points="13,2 13,7 18,7"/><polyline points="2,13 7,13 7,18"/><polyline points="18,13 13,13 13,18"/></svg>`;

/**
 * Konva-based renderer for Viable System Model (VSM) diagrams.
 *
 * Inject it into any DOM container, pass a {@link VsmSystem} data tree, and
 * listen for {@link VsmEvent} callbacks to drive navigation and UI.
 *
 * @example
 * ```typescript
 * const renderer = new VsmRenderer({
 *   container: document.getElementById('canvas')!,
 *   system: myVsmData,
 *   onEvent: (e) => { if (e.type === 'click:s1') navigate(e.unit); },
 * });
 * // later:
 * renderer.setSystem(drillDownTarget);
 * // cleanup:
 * renderer.destroy();
 * ```
 *
 * @see {@link https://github.com/captador/vsm-renderer/blob/main/docs/DEVELOPER.md Developer Guide}
 */
export class VsmRenderer {
  // Konva stage and layers
  private stage!: Konva.Stage;
  private layers: Record<string, Konva.Layer> = {};

  // Channel groups for toggling
  private channelGroups: Record<ChannelId, Konva.Group> = {
    a: new Konva.Group(),
    b: new Konva.Group(),
    c: new Konva.Group(),
    d: new Konva.Group(),
    e: new Konva.Group(),
    f: new Konva.Group(),
    g: new Konva.Group(),
  };

  // Current state
  private system!: VsmSystem;
  private channels!: ChannelVisibility;
  private onEvent?: (event: VsmEvent) => void;
  private theme: RendererTheme = 'light';
  private colors: Palette = COLORS;
  private controlButtons: HTMLButtonElement[] = [];
  /** Recursive-mode toggle and up-one-level controls (state shown on the button). */
  private recursionBtn: HTMLButtonElement | null = null;
  private upBtn: HTMLButtonElement | null = null;
  private downBtn: HTMLButtonElement | null = null;
  /** Open drill-down menu (holons of the current level) and its document listeners. */
  private downMenu: { el: HTMLElement; dispose: () => void } | null = null;

  // Recursion rendering + infinite zoom state
  private recursive: boolean;
  private recursionDepth: number;
  private infiniteZoom: boolean;
  /** True when infiniteZoom was switched on automatically by recursive mode. */
  private infiniteZoomAuto: boolean;
  /** Whether double-clicking a holon drills into it. */
  private drillOnDoubleClick: boolean;
  /** Host-supplied text boxes, drawn on the annotations layer. */
  private annotations: VsmAnnotation[];

  /**
   * Geometry of the current S1 units (plain or filled-holon glyphs), from the
   * last render — shared by the layer renderers and the selection highlight.
   */
  private unitGlyphs: UnitGlyph[] = [];

  /**
   * Top-level filled holons (recursive mode). Their interiors are built on
   * demand for the current viewport — see {@link refreshHolonDetail}.
   */
  private holonViews: HolonView[] = [];

  // Drill-down breadcrumb stack (ancestor systems, outermost first)
  private _path: VsmSystem[] = [];

  // Selection
  private selectionLayer!: Konva.Layer;
  private selectionItems: Array<Konva.Shape | Konva.Group> = [];

  // Controls overlay
  private controlsEl: HTMLElement | null = null;
  private fsChangeListener: (() => void) | null = null;

  // System name label overlay
  private systemLabelEl: HTMLElement | null = null;
  private levelLabel: string | null = null;

  // Hover tooltip overlay (metasystem names / descriptions)
  private tooltipEl: HTMLElement | null = null;
  /** The node the tooltip is shown for, if any. */
  private tooltipNode: Konva.Node | null = null;

  // Dimensions
  private width!: number;
  private height!: number;

  // Container element and optional container-size observation
  private containerEl!: HTMLElement;
  private resizeObserver: ResizeObserver | null = null;

  // Zoom/pan state
  private zoom: number = 1;
  private panX: number = 0;
  private panY: number = 0;

  constructor(
    options: VsmRendererOptions & {
      container: HTMLElement | string;
      system: VsmSystem;
      onEvent?: (event: VsmEvent) => void;
    }
  ) {
    // Set dimensions
    this.width = options.width || CANVAS_WIDTH;
    this.height = options.height || CANVAS_HEIGHT;

    // Set initial state
    this.system = options.system;
    this.levelLabel = options.levelLabel ?? null;
    this.channels = {
      a: true,
      b: true,
      c: true,
      d: true,
      e: true,
      f: true,
      g: false,
      ...options.channels,
    };
    this.onEvent = options.onEvent;
    this.theme = options.theme ?? 'light';
    this.colors = getColors(this.theme);
    this.recursive = options.recursive ?? false;
    this.recursionDepth = options.recursionDepth ?? DEFAULT_RECURSION_DEPTH;
    // Recursive mode needs unbounded zoom to reach deep nesting levels, so
    // it enables infiniteZoom unless the option was given explicitly.
    this.infiniteZoom = options.infiniteZoom ?? this.recursive;
    this.infiniteZoomAuto = options.infiniteZoom === undefined && this.recursive;
    this.drillOnDoubleClick = options.drillOnDoubleClick ?? true;
    this.annotations = [...(options.annotations ?? [])];

    // Create stage
    this.createStage(options.container);

    // Optionally track container size changes
    if (options.autoResize) this.startAutoResize();

    // Create layers
    this.createLayers();

    // Render initial system
    this.render();

    // Setup zoom/pan
    this.setupInteractions();

    // Emit ready event
    this.emitEvent({ type: 'ready' });
  }

  // ==========================================================================
  // Stage Setup
  // ==========================================================================

  /**
   * Create the Konva stage
   */
  private createStage(container: HTMLElement | string): void {
    const containerEl =
      typeof container === 'string'
        ? (document.querySelector(container) as HTMLElement)
        : container;

    if (!containerEl) {
      throw new Error(`Container not found: ${container}`);
    }

    this.containerEl = containerEl;

    this.stage = new Konva.Stage({
      container: containerEl as unknown as HTMLDivElement,
      width: this.width,
      height: this.height,
    });

    // Enable dragging for pan
    this.stage.draggable(true);

    // Inject controls overlay and system name label
    this.createControls(containerEl);
    this.createSystemLabel(containerEl);
    this.createTooltip(containerEl);
  }

  /**
   * Create all Konva layers
   */
  private createLayers(): void {
    // Layer order (bottom to top): env, channels, meta, units, top,
    // annotations, selection
    this.layers.env = new Konva.Layer();
    this.layers.channels = new Konva.Layer();
    this.layers.meta = new Konva.Layer();
    this.layers.units = new Konva.Layer();
    this.layers.top = new Konva.Layer();
    this.layers.annotations = new Konva.Layer({ listening: false });
    this.selectionLayer = new Konva.Layer();

    // Add layers to stage
    this.stage.add(
      this.layers.env,
      this.layers.channels,
      this.layers.meta,
      this.layers.units,
      this.layers.top,
      this.layers.annotations,
      this.selectionLayer
    );

    // Add channel groups to channels layer
    for (const channel of ['a', 'b', 'c', 'd', 'e', 'f', 'g'] as ChannelId[]) {
      this.layers.channels.add(this.channelGroups[channel]);
    }
  }

  /**
   * Start observing the container with a ResizeObserver; every size change
   * triggers {@link resize}. No-op in environments without ResizeObserver.
   */
  private startAutoResize(): void {
    if (typeof ResizeObserver === 'undefined') return;
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.containerEl);
  }

  /**
   * Stop the container ResizeObserver, if any.
   */
  private stopAutoResize(): void {
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
  }

  // ==========================================================================
  // Public API
  // ==========================================================================

  /**
   * Replace the rendered VSM with new system data and re-draw all layers.
   *
   * Use this when drilling down into a child VSM (`unit.children`) or
   * navigating back up to a parent. The selection highlight is cleared
   * automatically.
   *
   * The drill-down stack (see {@link drillUp}) is not extended by this
   * call; but when `system` is one of its ancestors — a host navigating up
   * with its own breadcrumbs — the stack is cut back to that level, so
   * {@link drillUp}, the up control and double-click continue from there.
   *
   * @param system - New VSM data tree to render.
   */
  setSystem(system: VsmSystem): void {
    const i = this._path.lastIndexOf(system);
    if (i >= 0) this._path.length = i;
    this.system = system;
    this.render();
  }

  /**
   * Navigate up one level in the drill-down stack.
   *
   * Pops the most recent ancestor and re-renders it, then emits
   * `{ type: 'drillUp', path }` with the remaining stack.
   * Does nothing if already at the root level. Also bound to the up control
   * next to the zoom buttons (disabled at the root level) and to
   * double-clicking the background.
   */
  drillUp(): void {
    if (this._path.length === 0) return;
    const parent = this._path.pop()!;
    this.setSystem(parent);
    if (this.onEvent) {
      this.onEvent({ type: 'drillUp', path: [...this._path] });
    }
  }

  /**
   * Navigate down into the S1 unit at `index` of the shown system, when it is
   * a holon (has `children`): the current system is pushed onto the
   * drill-down stack, the child system is rendered, and
   * `{ type: 'drillDown', index, unit, path }` is emitted — the same as
   * double-clicking the unit. Does nothing for a unit without `children`.
   * Works regardless of `drillOnDoubleClick`, which only governs
   * double-clicks. Also bound to the down control next to the zoom buttons,
   * which lists the holons of the shown level.
   *
   * @param index - Index of the unit in `system.s1`.
   */
  drillDown(index: number): void {
    const unit = this.system.s1[index];
    if (!unit?.children) return;
    this._path.push(this.system);
    this.setSystem(unit.children);
    this.onEvent?.({ type: 'drillDown', index, unit, path: [...this._path] });
  }

  /**
   * Toggle channel visibility without a full re-render.
   *
   * Only channels present in the partial map are changed; others keep their
   * current state. Channel IDs: `a` env overlaps, `b` S3* audit,
   * `c` op dependencies, `d` resource bargain, `e` command, `f` S2
   * coordination, `g` algedonic bypass.
   *
   * @param channels - Partial map of channel IDs to boolean visibility.
   *
   * @example
   * ```typescript
   * renderer.setChannels({ g: true });           // show algedonic bypass
   * renderer.setChannels({ b: false, c: false }); // hide audit + dependencies
   * ```
   */
  setChannels(channels: Partial<ChannelVisibility>): void {
    const prevC = this.channels.c;
    this.channels = { ...this.channels, ...channels };

    // Holon interiors draw their own channel c — rebuild them (only the
    // visible ones are built) so every level follows the toggle
    if (this.recursive && this.channels.c !== prevC) {
      this.render();
      return;
    }

    // Update channel group visibility
    for (const channel of ['a', 'b', 'c', 'd', 'e', 'f', 'g'] as ChannelId[]) {
      this.channelGroups[channel].visible(this.channels[channel]);
    }

    this.stage.batchDraw();
  }

  /**
   * Switch the diagram color theme at runtime and re-draw all layers.
   *
   * The Konva stage is transparent, so the host page background shows through
   * — in dark mode set the container/page background to a dark color. Only
   * colors that are unreadable on dark (navy connectors, unit labels,
   * amplifier arrows) change; mid greys and saturated fills are shared.
   *
   * @param theme - `'light'` or `'dark'`.
   */
  setTheme(theme: RendererTheme): void {
    this.theme = theme;
    this.colors = getColors(theme);
    this.render();
    this.refreshSystemLabel();
    this.applyControlsTheme();
    this.applyTooltipTheme();
  }

  /**
   * Toggle recursive rendering: show all recursion levels at once inside
   * every holon, instead of only via drill-down. When on, each holon's op
   * circle holds its child S1 units (recursively, up to
   * {@link setRecursionDepth}) and its management box — rotated 45° on the
   * circle's axis — holds the child metasystem, with S3* and S2 markers in
   * the gap between them. Every level uses the same holon shape. Interiors
   * are built for the current viewport only — those large enough in device
   * pixels (`HOLON_LOD_MIN_PX`) and near the screen — and update as you zoom
   * and pan. Re-renders the diagram (no-op when unchanged). Drill-down/up
   * navigation keeps working in this mode. Default `false`. Also toggled by
   * the built-in control next to the zoom buttons, which emits
   * `recursiveChange`.
   *
   * Enabling recursive mode also switches on infinite zoom (see
   * {@link setInfiniteZoom}) — deep nesting levels are sub-pixel at the
   * default `MAX_ZOOM` clamp and unreachable otherwise. Disabling recursive
   * mode restores the clamp, unless infinite zoom was enabled explicitly.
   *
   * @param recursive - `true` to show all recursion levels at once.
   *
   * @example
   * ```typescript
   * renderer.setRecursive(true);  // fractal view of the whole hierarchy
   * renderer.setRecursive(false); // back to drill-down-only
   * ```
   */
  setRecursive(recursive: boolean): void {
    if (recursive === this.recursive) return;
    const wasRecursive = this.recursive;
    this.recursive = recursive;
    // Enabling recursive mode turns on infinite zoom (deep nesting levels
    // are sub-pixel otherwise); disabling it restores the default clamp
    // unless infiniteZoom was set explicitly via setInfiniteZoom/options.
    if (recursive && !wasRecursive && !this.infiniteZoom) {
      this.infiniteZoom = true;
      this.infiniteZoomAuto = true;
    } else if (!recursive && wasRecursive && this.infiniteZoomAuto) {
      this.infiniteZoom = false;
      this.infiniteZoomAuto = false;
      this.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, this.zoom));
    }
    this.render();
  }

  /**
   * Set how many recursion levels are rendered inside each holon when
   * recursive mode is on. Default `Infinity` (the whole tree — levels are laid
   * out and drawn only as they become visible); pass a number to show fewer
   * levels. Re-renders the diagram (only has a visible effect while recursive
   * mode is on).
   *
   * @param depth - Number of nested levels to render (>= 1), or `Infinity`.
   */
  setRecursionDepth(depth: number): void {
    this.recursionDepth = depth;
    this.render();
  }

  /**
   * Toggle infinite zoom. When on, {@link zoomIn} / {@link zoomOut} and the
   * mouse wheel are no longer clamped to `MIN_ZOOM`/`MAX_ZOOM` — zoom is
   * effectively unbounded (kept only within a numerically safe range), so
   * deeply nested recursion levels can be reached by zooming in. When
   * turned off, the current zoom is clamped back into the default range.
   *
   * @param infinite - `true` for unbounded zoom.
   */
  setInfiniteZoom(infinite: boolean): void {
    this.infiniteZoom = infinite;
    this.infiniteZoomAuto = false; // an explicit call always wins over the recursive-mode default
    if (!infinite) {
      this.zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, this.zoom));
    }
    this.updateTransform();
  }

  /**
   * Turn drill-down on double-click on or off. When off, double-clicking a
   * holon only emits `dblclick:s1` — the rendered system stays, which suits
   * a host that shows the whole hierarchy in recursive mode. Default `true`.
   *
   * @param enabled - `true` to drill into a holon on double-click.
   */
  setDrillOnDoubleClick(enabled: boolean): void {
    this.drillOnDoubleClick = enabled;
  }

  /**
   * Replace the text boxes (instructions, hints, notes) drawn on top of the
   * diagram. Each {@link VsmAnnotation} gives only the text and the box
   * centre in diagram coordinates (the space of `S5`, `S2`, `rowY(i)`, …);
   * the renderer draws the box with its own font, padding, border and theme
   * colors, sized to fit the text (wrapping at `ANNOTATION_MAX_WIDTH`).
   * Boxes pan and zoom with the diagram, stay across {@link setSystem}
   * calls, and don't catch pointer events. Pass `[]` to remove them all.
   *
   * @param annotations - The boxes to show; replaces the previous ones.
   *
   * @example
   * ```typescript
   * import { S2 } from '@captador/vsm-renderer';
   * renderer.setAnnotations([
   *   { text: 'Click a box to edit it', x: 450, y: 20 },
   *   { text: 'Coordination rules live here', x: S2.cx, y: S2.botY + 40 },
   * ]);
   * ```
   */
  setAnnotations(annotations: VsmAnnotation[]): void {
    this.annotations = [...annotations];
    this.layers.annotations.destroyChildren();
    renderAnnotationLayer(this.layers.annotations, this.annotations, this.colors);
    this.layers.annotations.batchDraw();
  }

  /**
   * Reset zoom to 1× and pan to origin (top-left of the canvas aligns with
   * the container). Also bound to the canvas controls widget "1:1" button.
   */
  fitView(): void {
    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;
    this.updateTransform();
  }

  /**
   * Set the context label shown above the system name — typically the name of
   * the S1 unit that was drilled into. Pass `null` to revert to the single
   * system-name-only display (e.g. when navigating back to the root level).
   *
   * @param label - Unit name or other context string, or `null` to clear.
   *
   * @example
   * ```typescript
   * // drill down
   * renderer.setSystem(unit.children!);
   * renderer.setLevelLabel(unit.name); // e.g. "Operations Unit A"
   *
   * // navigate back up
   * renderer.setSystem(parentSystem);
   * renderer.setLevelLabel(null);
   * ```
   */
  setLevelLabel(label: string | null): void {
    this.levelLabel = label;
    this.refreshSystemLabel();
  }

  /** Alias for {@link fitView}. */
  resetView(): void {
    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;
    this.updateTransform();
  }

  /**
   * Resize the canvas stage and re-center the diagram.
   *
   * Call this when the container changes size (window resize, browser
   * fullscreen, sidebar collapse). With no arguments the stage is sized to
   * the container's current `clientWidth` / `clientHeight`; when the
   * container reports zero (e.g. while hidden) the current dimension is
   * kept.
   *
   * Zoom and vertical pan are preserved; horizontal pan is re-centered so
   * the diagram spine (`SPINE_X`) stays in the middle of the new width. The
   * built-in fullscreen toggle calls this automatically on
   * `fullscreenchange`, and the `autoResize` constructor option wires it to
   * a container `ResizeObserver`.
   *
   * @param width - New stage width in pixels. Default: container `clientWidth`.
   * @param height - New stage height in pixels. Default: container `clientHeight`.
   *
   * @example
   * ```typescript
   * // manual:
   * const ro = new ResizeObserver(() => renderer.resize());
   * ro.observe(container);
   *
   * // or built-in:
   * const renderer = new VsmRenderer({ container, system, autoResize: true });
   * ```
   */
  resize(width?: number, height?: number): void {
    const w = width ?? (this.containerEl.clientWidth || this.width);
    const h = height ?? (this.containerEl.clientHeight || this.height);
    this.width = w;
    this.height = h;
    this.stage.size({ width: w, height: h });
    // Keep the spine horizontally centered at the current zoom level
    this.panX = w / 2 - SPINE_X * this.zoom;
    this.updateTransform();
  }

  /**
   * Scale the canvas up. Clamped to `MAX_ZOOM` (6×), unless
   * {@link setInfiniteZoom} is on — then effectively unbounded.
   *
   * @param factor - Zoom multiplier applied to the current scale. Default `1.4`.
   */
  zoomIn(factor: number = 1.4): void {
    const max = this.infiniteZoom ? MAX_INF_ZOOM : MAX_ZOOM;
    this.zoom = Math.min(max, this.zoom * factor);
    this.updateTransform();
  }

  /**
   * Scale the canvas down. Clamped to `MIN_ZOOM` (0.1×), unless
   * {@link setInfiniteZoom} is on — then effectively unbounded.
   *
   * @param factor - Zoom divisor applied to the current scale. Default `1.4`.
   */
  zoomOut(factor: number = 1.4): void {
    const min = this.infiniteZoom ? MIN_INF_ZOOM : MIN_ZOOM;
    this.zoom = Math.max(min, this.zoom / factor);
    this.updateTransform();
  }

  /**
   * Tear down the renderer: disconnects the container `ResizeObserver` (if
   * `autoResize` was enabled), removes the controls overlay DOM element,
   * de-registers the `fullscreenchange` listener, and destroys the Konva
   * stage. Call this in framework cleanup hooks (React `useEffect` return,
   * Vue `onUnmounted`, etc.).
   */
  destroy(): void {
    this.stopAutoResize();
    if (this.fsChangeListener) {
      document.removeEventListener('fullscreenchange', this.fsChangeListener);
      this.fsChangeListener = null;
    }
    if (this.controlsEl) {
      this.controlsEl.remove();
      this.controlsEl = null;
    }
    if (this.systemLabelEl) {
      this.systemLabelEl.remove();
      this.systemLabelEl = null;
    }
    if (this.tooltipEl) {
      this.tooltipEl.remove();
      this.tooltipEl = null;
    }
    this.tooltipNode = null;
    this.controlButtons = [];
    this.closeDownMenu();
    this.recursionBtn = null;
    this.upBtn = null;
    this.downBtn = null;
    this.stage.destroy();
    this.stage = null as unknown as Konva.Stage;
  }

  // ==========================================================================
  // Rendering
  // ==========================================================================

  /**
   * Main render method - rebuilds all layers using component renderers
   */
  private render(): void {
    // Clear selection, tooltip and all layers
    this.clearSelection();
    this.hideTooltip();
    this.clearLayers();

    // Update system name label and the controls that depend on the state
    // (recursion toggle, up / down one level); a drill-down menu lists the
    // previous level's units, so it closes
    this.refreshSystemLabel();
    this.closeDownMenu();
    this.refreshControls();

    // Host annotations are independent of the system, so they are drawn
    // even when there is nothing else to draw
    renderAnnotationLayer(this.layers.annotations, this.annotations, this.colors);

    // Get number of S1 units
    const n = this.system.s1.length;
    if (n === 0) {
      this.stage.batchDraw();
      return;
    }

    // Unit geometry for this render: one pure layout pass over the system
    // tree (filled holons in recursive mode), shared by all layers and by the
    // selection highlight
    const recursion = this.recursive
      ? { depth: this.recursionDepth, channels: this.channels }
      : undefined;
    this.unitGlyphs = layoutUnits(this.system, recursion?.depth ?? 0);
    this.holonViews = [];

    // Render each layer using component renderers
    renderEnvironmentLayer(
      this.layers.env,
      this.system,
      (e) => this.emitEvent(e),
      this.colors,
      this.unitGlyphs
    );
    this.renderChannelsLayer();
    renderMetasystemLayer(this.layers.meta, this.system, (e) => this.emitEvent(e), this.colors);
    renderUnitsLayer(
      this.layers.units,
      this.system,
      (e) => this.emitEvent(e),
      this.colors,
      recursion,
      this.unitGlyphs,
      // holon interiors are built per viewport by refreshHolonDetail()
      { views: this.holonViews, world: IDENTITY }
    );
    renderTopLayer(this.layers.top, this.colors);

    // Draw all layers
    this.stage.batchDraw();

    // Update transform
    this.updateTransform();
  }

  /**
   * Render channels layer with component renderer
   */
  private renderChannelsLayer(): void {
    // Clear channel groups
    for (const channel of ['a', 'b', 'c', 'd', 'e', 'f', 'g'] as ChannelId[]) {
      this.channelGroups[channel].destroyChildren();
    }

    // Use the ChannelRenderer
    const groups = renderChannelLayer(
      this.layers.channels,
      this.system,
      this.channels,
      this.colors,
      this.unitGlyphs
    );

    // Update our channel group references
    for (const channel of ['a', 'b', 'c', 'd', 'e', 'f', 'g'] as ChannelId[]) {
      this.channelGroups[channel] = groups[channel];
    }
  }

  /**
   * Clear all layers
   */
  private clearLayers(): void {
    for (const layer of Object.values(this.layers)) {
      layer.destroyChildren();
    }
  }

  /**
   * Update stage transform based on zoom/pan
   */
  private updateTransform(): void {
    // The tooltip is anchored to an element that is about to move
    this.hideTooltip();
    this.stage.scale({ x: this.zoom, y: this.zoom });
    this.stage.position({ x: this.panX, y: this.panY });
    this.refreshHolonDetail();
    this.stage.batchDraw();
  }

  /**
   * Level of detail for recursive mode: build and show the interiors of the
   * filled holons that are large enough on the physical screen (device
   * pixels, so the pixel ratio counts) and near the viewport; hide or free
   * the others. Called on every zoom, pan, resize and render.
   */
  private refreshHolonDetail(): void {
    if (this.holonViews.length === 0) return;
    updateHolonDetail(this.holonViews, this.viewport(), {
      channels: this.channels,
      colors: this.colors,
    });
  }

  /** Current stage transform, size and canvas pixel ratio. */
  private viewport(): Viewport {
    const canvas = (
      this.layers.units as { getCanvas?: () => { getPixelRatio?: () => number } }
    ).getCanvas?.();
    const pixelRatio =
      canvas?.getPixelRatio?.() ||
      (typeof window !== 'undefined' ? window.devicePixelRatio : 0) ||
      1;
    return {
      zoom: this.stage.scaleX(),
      x: this.stage.x(),
      y: this.stage.y(),
      width: this.width,
      height: this.height,
      pixelRatio,
    };
  }

  // ==========================================================================
  // Utility Methods
  // ==========================================================================

  /**
   * Emit an event to the host, updating the selection highlight first.
   */
  private emitEvent(event: VsmEvent): void {
    if (event.type === 'drillDown') {
      if (!this.drillOnDoubleClick) return;
      // A holon nested in other holons (recursive mode): every system on the
      // way down becomes a breadcrumb, so drillUp() climbs back level by level
      const between = (event.holonPath ?? []).map((s) => s.unit.children!);
      this._path.push(this.system, ...between);
      const enriched: VsmEvent = { ...event, path: [...this._path] };
      this.setSystem(event.unit.children!);
      if (this.onEvent) this.onEvent(enriched);
      return;
    }
    this.updateSelection(event);
    if (this.onEvent) {
      this.onEvent(event);
    }
  }

  // ==========================================================================
  // Selection highlighting
  // ==========================================================================

  private clearSelection(): void {
    this.selectionItems.forEach((s) => s.destroy());
    this.selectionItems = [];
    if (this.selectionLayer) this.selectionLayer.batchDraw();
  }

  private applySelection(items: Array<Konva.Shape | Konva.Group>): void {
    this.clearSelection();
    items.forEach((s) => this.selectionLayer.add(s));
    this.selectionItems = items;
    this.selectionLayer.batchDraw();
  }

  /**
   * Factories for the dashed highlight outlines. `extra` is merged into every
   * shape (nested highlights keep a constant screen stroke width).
   */
  private selectionShapes(extra: Record<string, unknown> = {}) {
    const style = {
      stroke: this.colors.navy,
      strokeWidth: 2,
      dash: [6, 4],
      listening: false,
      ...extra,
    };
    const P = 3; // padding around the shape

    const rect = (x: number, y: number, w: number, h: number, cr = 7) =>
      new Konva.Rect({
        x: x - P,
        y: y - P,
        width: w + P * 2,
        height: h + P * 2,
        cornerRadius: cr + P,
        ...style,
      });

    const circle = (x: number, y: number, r: number) =>
      new Konva.Circle({ x, y, radius: r + P, ...style });

    const poly = (points: number[]) => new Konva.Line({ points, closed: true, ...style });

    /** Outline exactly what was drawn: plain unit or filled holon glyph. */
    const unit = (g: UnitGlyph) => {
      const m = g.mgmt;
      return [
        circle(g.op.x, g.op.y, g.op.r),
        new Konva.Rect({
          x: m.x,
          y: m.y,
          width: m.w + P * 2,
          height: m.h + P * 2,
          offsetX: m.w / 2 + P,
          offsetY: m.h / 2 + P,
          rotation: m.rotation,
          cornerRadius: (g.fill ? 6 : 7) + P,
          ...style,
        }),
      ];
    };

    return { rect, circle, poly, unit };
  }

  /**
   * Highlight an element inside a filled holon: the same outlines as at the
   * top level, drawn in the holon window's coordinates (a group carrying the
   * composed window transform).
   */
  private updateNestedSelection(event: VsmEvent, holonPath: HolonPath): void {
    const placed = placeHolonPath(
      this.unitGlyphs,
      holonPath.map((s) => s.index)
    );
    const holon = placed?.[placed.length - 1];
    if (!holon) {
      // The path is not drawn as nested holons (stale event) — nothing to outline
      this.clearSelection();
      return;
    }
    const { glyph, world } = holon;
    const sel = this.selectionShapes({ strokeScaleEnabled: false });
    const flat = (pts: Pt[] | undefined) => (pts ?? []).flatMap((p) => [p.x, p.y]);
    const bars = { 'click:s5': S5, 'click:s4': S4, 'click:s3': S3 } as const;

    let at: Similarity;
    let shapes: Konva.Shape[];
    switch (event.type) {
      case 'click:s1': {
        // child S1 units live in the op window
        const g = glyph.fill.units[event.index];
        if (!g) return;
        at = composeSimilarity(world, glyph.fill.ops);
        shapes = sel.unit(g);
        break;
      }
      case 'click:s5':
      case 'click:s4':
      case 'click:s3': {
        // child S5/S4/S3 bars live in the frame window
        const b = bars[event.type];
        at = composeSimilarity(world, glyph.fill.meta);
        shapes = [sel.rect(b.x, b.y, b.width, b.height)];
        break;
      }
      case 'click:s3star':
        // the markers are drawn next to the holon, in its diagram
        at = world;
        shapes = [sel.poly(flat(glyph.s3star))];
        break;
      case 'click:s2':
        at = world;
        shapes = [sel.poly(flat(glyph.s2))];
        break;
      default:
        // double-clicks keep the selection of the preceding click
        return;
    }
    const group = new Konva.Group({ ...groupTransform(at), listening: false });
    shapes.forEach((s) => group.add(s));
    this.applySelection([group]);
  }

  private updateSelection(event: VsmEvent): void {
    const holonPath = 'holonPath' in event ? event.holonPath : undefined;
    if (holonPath && holonPath.length > 0) {
      this.updateNestedSelection(event, holonPath);
      return;
    }

    const P = 3; // padding around the shape (env blobs below)
    const STROKE = this.colors.navy;
    const SW = 2;
    const DASH = [6, 4];
    const { rect: selRect, poly: selPoly, unit: selUnit } = this.selectionShapes();

    switch (event.type) {
      case 'click:s5':
        this.applySelection([selRect(S5.x, S5.y, S5.width, S5.height)]);
        break;
      case 'click:s4':
        this.applySelection([selRect(S4.x, S4.y, S4.width, S4.height)]);
        break;
      case 'click:s3':
        this.applySelection([selRect(S3.x, S3.y, S3.width, S3.height)]);
        break;
      case 'click:s3star':
        this.applySelection([
          selPoly([
            S3STAR.cx - 30,
            S3STAR.topY,
            S3STAR.cx + 30,
            S3STAR.topY,
            S3STAR.cx,
            S3STAR.botY,
          ]),
        ]);
        break;
      case 'click:s2':
        this.applySelection([selPoly([S2.cx - 30, S2.botY, S2.cx + 30, S2.botY, S2.cx, S2.topY])]);
        break;
      case 'click:s1': {
        // Outline exactly what was drawn: plain unit or filled holon glyph
        const g = this.unitGlyphs[event.index];
        if (!g) break;
        this.applySelection(selUnit(g));
        break;
      }
      case 'click:env': {
        // event.index is the blob's position in system.environments; the
        // blob is drawn on the row of the S1 unit it maps to (s1Id), or below
        // all S1 rows when unmapped — highlight it where it is drawn
        const row = envRows(this.system)[event.index] ?? event.index;
        const y = rowY(row);
        this.applySelection([
          new Konva.Ellipse({
            x: ENV_X,
            y,
            radiusX: 43 + P,
            radiusY: 86 + P,
            stroke: STROKE,
            strokeWidth: SW,
            dash: DASH,
            listening: false,
          }),
        ]);
        break;
      }
      case 'click:futureEnv':
        this.applySelection([
          new Konva.Ellipse({
            x: ENV_X,
            y: 150,
            radiusX: 46 + P,
            radiusY: 40 + P,
            stroke: STROKE,
            strokeWidth: SW,
            dash: DASH,
            listening: false,
          }),
        ]);
        break;
      case 'dblclick:s1':
      case 'dblclick:futureEnv':
      case 'dblclick:env':
        // Selection was already set by the preceding click event — no change needed.
        break;
      case 'click:background':
      case 'dblclick:background':
      case 'drillDown':
      case 'drillUp':
      case 'ready':
        this.clearSelection();
        break;
      // channel click: no selection shape
    }
  }

  // ==========================================================================
  // Controls overlay
  // ==========================================================================

  private createSystemLabel(container: HTMLElement): void {
    const el = document.createElement('div');
    el.style.cssText =
      'position:absolute;top:12px;left:12px;pointer-events:none;z-index:99;' +
      'font-family:-apple-system,system-ui,sans-serif;line-height:1.35;border-radius:8px;';
    container.appendChild(el);
    this.systemLabelEl = el;
    this.refreshSystemLabel();
  }

  private refreshSystemLabel(): void {
    const el = this.systemLabelEl;
    if (!el) return;

    // Font colors are constant across themes (the S1/system name must not
    // change color in dark mode); in dark theme the label gets a light
    // backing pill so the unchanged dark font stays readable on the dark
    // canvas.
    const dark = this.theme === 'dark';
    el.style.background = dark ? 'rgba(255,255,255,0.88)' : 'transparent';
    el.style.padding = dark ? '6px 10px' : '0';

    const lineStyle = 'white-space:nowrap;max-width:440px;overflow:hidden;text-overflow:ellipsis;';

    const mkLine = (text: string, size: string, weight: string, color: string): HTMLDivElement => {
      const d = document.createElement('div');
      d.style.cssText = `${lineStyle}font-size:${size};font-weight:${weight};color:${color};`;
      d.textContent = text;
      return d;
    };

    while (el.firstChild) el.removeChild(el.firstChild);

    if (this.levelLabel) {
      el.appendChild(mkLine(this.levelLabel, '14px', '700', COLORS.navy));
      el.appendChild(mkLine(this.system.name, '11px', '400', COLORS.labelMuted));
    } else {
      el.appendChild(mkLine(this.system.name, '14px', '700', COLORS.navy));
    }
  }

  // ==========================================================================
  // Hover tooltip
  // ==========================================================================

  /**
   * DOM tooltip overlay: constant screen size at any zoom level, never
   * clipped by the canvas and never part of it, like the other overlays.
   */
  private createTooltip(container: HTMLElement): void {
    const el = document.createElement('div');
    el.setAttribute('role', 'tooltip');
    el.style.cssText =
      'position:absolute;left:0;top:0;display:none;pointer-events:none;z-index:101;' +
      'max-width:260px;padding:5px 8px;border-radius:4px;box-sizing:border-box;' +
      'font-family:-apple-system,system-ui,sans-serif;font-size:11px;line-height:1.4;' +
      'box-shadow:0 1px 4px rgba(0,0,0,0.25);white-space:pre-line;overflow-wrap:anywhere;';
    container.appendChild(el);
    this.tooltipEl = el;
    this.applyTooltipTheme();
  }

  private applyTooltipTheme(): void {
    const el = this.tooltipEl;
    if (!el) return;
    // Dark chip; lifted a little in dark theme so it stands out from the
    // dark canvas
    const dark = this.theme === 'dark';
    el.style.background = dark ? 'rgba(58,63,72,0.96)' : 'rgba(42,42,42,0.92)';
    el.style.color = '#FFFFFF';
    el.style.border = dark ? '1px solid rgba(255,255,255,0.18)' : 'none';
  }

  /** Show the tooltip of the element under the pointer, or hide it if it has none. */
  private updateTooltip(target: Konva.Node | Konva.Stage | null | undefined): void {
    const hit = target && target !== (this.stage as unknown) ? findTooltip(target) : null;
    if (!hit) {
      this.hideTooltip();
      return;
    }
    if (hit.node === this.tooltipNode) return;
    this.showTooltip(hit.node, hit.content);
  }

  /**
   * Show `content` next to `node`: right of its on-screen bounds, or left of
   * them when there is no room on the right, kept inside the container.
   */
  private showTooltip(node: Konva.Node, content: TooltipContent): void {
    const el = this.tooltipEl;
    if (!el) return;

    while (el.firstChild) el.removeChild(el.firstChild);
    const title = document.createElement('div');
    title.style.fontWeight = '700';
    title.textContent = content.title;
    el.appendChild(title);
    if (content.body) {
      const body = document.createElement('div');
      body.style.marginTop = '2px';
      body.style.opacity = '0.9';
      body.textContent = content.body;
      el.appendChild(body);
    }
    el.style.display = 'block';
    this.tooltipNode = node;

    // Element outline on screen, relative to the canvas; the canvas may be
    // offset inside the container (padding), the overlay is not
    const r = tooltipAnchorRect(node);
    const canvasEl = (this.stage as { content?: HTMLElement }).content;
    const ox = canvasEl?.offsetLeft ?? 0;
    const oy = canvasEl?.offsetTop ?? 0;
    const gap = 8;
    const cw = this.containerEl.clientWidth || this.width;
    const ch = this.containerEl.clientHeight || this.height;
    const tw = el.offsetWidth;
    const th = el.offsetHeight;
    let left = ox + r.x + r.width + gap;
    if (left + tw > cw) left = ox + r.x - gap - tw;
    const top = oy + r.y;
    el.style.left = `${Math.round(Math.max(0, Math.min(left, cw - tw)))}px`;
    el.style.top = `${Math.round(Math.max(0, Math.min(top, ch - th)))}px`;
  }

  private hideTooltip(): void {
    this.tooltipNode = null;
    if (this.tooltipEl) this.tooltipEl.style.display = 'none';
  }

  private controlsBtnStyle(): string {
    const dark = this.theme === 'dark';
    const border = dark ? '#3A4150' : '#D0D0D0';
    const bg = dark ? '#262B36' : 'white';
    const fg = dark ? '#D6DAE2' : '#444';
    return (
      'width:32px;height:32px;border:1px solid ' +
      border +
      ';border-radius:6px;background:' +
      bg +
      ';' +
      'color:' +
      fg +
      ';cursor:pointer;display:flex;align-items:center;justify-content:center;' +
      'padding:0;box-shadow:0 1px 4px rgba(0,0,0,0.15);font-size:12px;font-weight:600;line-height:1;'
    );
  }

  private controlsHoverBg(): string {
    return this.theme === 'dark' ? '#333A48' : '#F0F4F8';
  }

  private applyControlsTheme(): void {
    for (const btn of this.controlButtons) this.styleControl(btn);
  }

  /** Base style plus the button's state: pressed (toggle on) or disabled. */
  private styleControl(btn: HTMLButtonElement): void {
    btn.style.cssText = this.controlsBtnStyle();
    const dark = this.theme === 'dark';
    if (btn.getAttribute('aria-pressed') === 'true') {
      btn.style.background = dark ? '#33405A' : '#E8F0FE';
      btn.style.borderColor = dark ? '#8FA8E8' : COLORS.navy;
      btn.style.color = dark ? '#FFFFFF' : COLORS.navy;
    }
    if (btn.disabled) {
      btn.style.opacity = '0.4';
      btn.style.cursor = 'default';
      btn.style.boxShadow = 'none';
    }
  }

  /** Sync the recursion toggle and the up / down controls with the renderer state. */
  private refreshControls(): void {
    const rec = this.recursionBtn;
    if (rec) {
      rec.setAttribute('aria-pressed', String(this.recursive));
      rec.title = this.recursive ? 'Hide recursion levels' : 'Show all recursion levels';
      this.styleControl(rec);
    }
    const up = this.upBtn;
    if (up) {
      up.disabled = this._path.length === 0;
      up.title = up.disabled ? 'Up one level (at top level)' : 'Up one level';
      this.styleControl(up);
    }
    const down = this.downBtn;
    if (down) {
      down.disabled = this.drillableUnits().length === 0;
      down.title = down.disabled ? 'Drill down (no units to drill into)' : 'Drill down into a unit';
      down.setAttribute('aria-expanded', String(this.downMenu !== null));
      this.styleControl(down);
    }
  }

  /** Units of the shown system that can be drilled into, with their index. */
  private drillableUnits(): Array<{ index: number; unit: S1Unit }> {
    return this.system.s1.flatMap((unit, index) => (unit.children ? [{ index, unit }] : []));
  }

  private toggleDownMenu(): void {
    if (this.downMenu) this.closeDownMenu();
    else this.openDownMenu();
  }

  /**
   * Menu of the shown level's holons, left of the down control: picking one
   * drills into it. Arrow keys move between items, Escape or a click outside
   * closes it.
   */
  private openDownMenu(): void {
    const btn = this.downBtn;
    const panel = this.controlsEl;
    const units = this.drillableUnits();
    if (!btn || !panel || units.length === 0) return;

    const dark = this.theme === 'dark';
    const fg = dark ? '#D6DAE2' : '#333';
    const muted = dark ? '#8C93A3' : '#888';
    const hoverBg = this.controlsHoverBg();
    const menu = document.createElement('div');
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', 'Drill down into');
    menu.style.cssText =
      'position:absolute;right:40px;display:flex;flex-direction:column;min-width:180px;' +
      'max-width:280px;max-height:60vh;overflow-y:auto;padding:4px;border-radius:6px;' +
      `background:${dark ? '#262B36' : 'white'};border:1px solid ${dark ? '#3A4150' : '#D0D0D0'};` +
      'box-shadow:0 2px 8px rgba(0,0,0,0.2);font-family:-apple-system,system-ui,sans-serif;' +
      'font-size:12px;line-height:1.3;';
    menu.style.top = `${btn.offsetTop}px`;

    const items = units.map(({ index, unit }) => {
      const item = document.createElement('button');
      item.setAttribute('role', 'menuitem');
      item.dataset.index = String(index);
      item.style.cssText =
        'display:flex;gap:8px;align-items:baseline;text-align:left;border:0;border-radius:4px;' +
        `background:transparent;color:${fg};padding:6px 8px;cursor:pointer;font:inherit;`;
      const row = document.createElement('span');
      row.textContent = `1${String.fromCharCode(97 + index)}`;
      row.style.cssText = `color:${muted};font-weight:600;flex:none;`;
      const name = document.createElement('span');
      name.textContent = unit.name || unit.id;
      name.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
      item.append(row, name);
      if (unit.description) item.title = unit.description;
      const highlight = (on: boolean) => {
        item.style.background = on ? hoverBg : 'transparent';
      };
      item.addEventListener('mouseenter', () => highlight(true));
      item.addEventListener('mouseleave', () => highlight(false));
      item.addEventListener('focus', () => highlight(true));
      item.addEventListener('blur', () => highlight(false));
      item.addEventListener('click', (e) => {
        e.stopPropagation();
        this.closeDownMenu();
        this.drillDown(index);
      });
      menu.appendChild(item);
      return item;
    });

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        this.closeDownMenu();
        btn.focus();
        return;
      }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      const at = items.indexOf(document.activeElement as HTMLButtonElement);
      const step = e.key === 'ArrowDown' ? 1 : -1;
      items[(at + step + items.length) % items.length].focus();
    };
    const onPointerDown = (e: Event) => {
      const t = e.target as Node | null;
      if (t && (menu.contains(t) || btn.contains(t))) return;
      this.closeDownMenu();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointerDown);

    panel.appendChild(menu);
    this.downMenu = {
      el: menu,
      dispose: () => {
        document.removeEventListener('keydown', onKey);
        document.removeEventListener('pointerdown', onPointerDown);
        menu.remove();
      },
    };
    btn.setAttribute('aria-expanded', 'true');
    items[0].focus();
  }

  private closeDownMenu(): void {
    if (!this.downMenu) return;
    this.downMenu.dispose();
    this.downMenu = null;
    this.downBtn?.setAttribute('aria-expanded', 'false');
  }

  private createControls(container: HTMLElement): void {
    container.style.position = 'relative';

    const panel = document.createElement('div');
    panel.style.cssText =
      'position:absolute;top:16px;right:16px;display:flex;flex-direction:column;gap:4px;z-index:100;';

    const makeBtn = (title: string, icon: string, onClick: () => void): HTMLButtonElement => {
      const btn = document.createElement('button');
      btn.title = title;
      btn.innerHTML = icon;
      btn.style.cssText = this.controlsBtnStyle();
      btn.addEventListener('mouseenter', () => {
        if (!btn.disabled) btn.style.background = this.controlsHoverBg();
      });
      btn.addEventListener('mouseleave', () => this.styleControl(btn));
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        onClick();
      });
      this.controlButtons.push(btn);
      return btn;
    };

    panel.appendChild(makeBtn('Zoom in', ICON_ZOOM_IN, () => this.zoomIn()));
    panel.appendChild(makeBtn('Zoom out', ICON_ZOOM_OUT, () => this.zoomOut()));
    panel.appendChild(makeBtn('Reset zoom (1:1)', '1:1', () => this.resetView()));

    const fsBtn = makeBtn('Toggle fullscreen', ICON_FULLSCREEN, () => this.toggleFullscreen());
    const onFsChange = () => {
      fsBtn.innerHTML = document.fullscreenElement ? ICON_FULLSCREEN_EXIT : ICON_FULLSCREEN;
      // The container takes the full screen on fullscreen — re-fit the stage
      this.resize();
    };
    document.addEventListener('fullscreenchange', onFsChange);
    this.fsChangeListener = onFsChange;
    panel.appendChild(fsBtn);

    // Navigation controls — usable in fullscreen, where the host UI is hidden
    const recBtn = makeBtn('Show all recursion levels', ICON_RECURSION, () => {
      this.setRecursive(!this.recursive);
      this.onEvent?.({ type: 'recursiveChange', recursive: this.recursive });
    });
    recBtn.dataset.control = 'recursion';
    this.recursionBtn = recBtn;
    const spacer = document.createElement('div');
    spacer.style.height = '4px';
    panel.appendChild(spacer);
    panel.appendChild(recBtn);

    const upBtn = makeBtn('Up one level', ICON_LEVEL_UP, () => this.drillUp());
    upBtn.dataset.control = 'up';
    this.upBtn = upBtn;
    panel.appendChild(upBtn);

    const downBtn = makeBtn('Drill down into a unit', ICON_LEVEL_DOWN, () => this.toggleDownMenu());
    downBtn.dataset.control = 'down';
    downBtn.setAttribute('aria-haspopup', 'menu');
    downBtn.setAttribute('aria-expanded', 'false');
    this.downBtn = downBtn;
    panel.appendChild(downBtn);

    container.appendChild(panel);
    this.controlsEl = panel;
  }

  private toggleFullscreen(): void {
    const container = this.stage.container();
    const request = document.fullscreenElement
      ? document.exitFullscreen()
      : container.requestFullscreen();
    // requestFullscreen/exitFullscreen reject with a TypeError when the
    // request is not granted (fullscreen blocked for the site, iframe without
    // allow="fullscreen", platform restriction). Swallow the rejection so the
    // toggle never surfaces as an unhandledrejection in the host app
    // (Sentry issue 160357546 in vsm7-react).
    request.catch(() => {});
  }

  // ==========================================================================
  // Interaction Setup
  // ==========================================================================

  /**
   * Setup zoom and pan interactions
   */
  private setupInteractions(): void {
    const stage = this.stage;

    // Wheel zoom
    stage.on('wheel', (e) => {
      e.evt.preventDefault();
      const oldScale = stage.scaleX();
      const pointer = stage.getPointerPosition();

      if (!pointer) return;

      // Calculate new scale — proportional to the scroll amount.
      // macOS two-finger pinch delivers many wheel events per second
      // with small deltas; a fixed ±10% step per event compounded
      // multiplicatively and made trackpad zoom feel explosive. Scaling
      // by deltaY keeps trackpads smooth; a standard mouse notch
      // (|deltaY| ≈ 100) zooms ~20%, and one event is capped so a
      // bursty delta cannot jump the view.
      const step = Math.exp(-e.evt.deltaY * 0.002);
      const newScale = oldScale * Math.min(1.25, Math.max(1 / 1.25, step));

      // Clamp scale (effectively unbounded when infiniteZoom is on)
      const minZoom = this.infiniteZoom ? MIN_INF_ZOOM : MIN_ZOOM;
      const maxZoom = this.infiniteZoom ? MAX_INF_ZOOM : MAX_ZOOM;
      if (newScale < minZoom || newScale > maxZoom) return;

      // Zoom around pointer
      const mousePointTo = {
        x: (pointer.x - stage.x()) / oldScale,
        y: (pointer.y - stage.y()) / oldScale,
      };

      stage.scale({ x: newScale, y: newScale });

      const newPos = {
        x: pointer.x - mousePointTo.x * newScale,
        y: pointer.y - mousePointTo.y * newScale,
      };

      stage.position(newPos);
      this.hideTooltip();
      // Sync internal zoom/pan state so zoomIn/zoomOut buttons, fitView and
      // resize() compose with wheel zoom instead of resetting to this.zoom
      this.zoom = stage.scaleX();
      this.panX = stage.x();
      this.panY = stage.y();
      this.refreshHolonDetail();
      stage.batchDraw();
    });

    stage.on('dragstart', () => {
      stage.container().style.cursor = 'grabbing';
      this.hideTooltip();
    });

    // Hover tooltip: follows whichever tooltip-marked element (S1 units,
    // metasystem bars and triangles, holon S3*/S2 markers) is under the pointer
    stage.on('mousemove', (e) => {
      if (stage.isDragging?.()) return;
      this.updateTooltip(e.target);
    });
    stage.on('mouseleave', () => this.hideTooltip());

    // Panning brings holons into view — build their interiors as they come
    stage.on('dragmove', () => this.refreshHolonDetail());

    stage.on('dragend', () => {
      stage.container().style.cursor = 'grab';
      // Sync internal pan state so the zoom buttons continue from here
      // instead of jumping back to the pre-drag position
      this.panX = stage.x();
      this.panY = stage.y();
      this.refreshHolonDetail();
    });

    // Click on empty canvas — shape click/tap handlers don't set cancelBubble,
    // so guard by target to avoid firing when a shape was hit.
    stage.on('click tap', (e) => {
      if (e.target !== stage) return;
      this.emitEvent({ type: 'click:background' });
    });

    // Double-click/double-tap on empty canvas: emit event, then drill up or reset view
    stage.on('dblclick dbltap', (_e) => {
      this.emitEvent({ type: 'dblclick:background' });
      if (this._path.length > 0) {
        this.drillUp();
      } else {
        this.fitView();
      }
    });
  }
}
