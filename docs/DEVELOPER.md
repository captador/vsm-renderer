# VSM Renderer — Developer Guide

This guide covers the public API, event system, and internal Konva implementation for contributors and library consumers who want to integrate vsm-renderer at a deeper level.

---

## Installation

```bash
pnpm add vsm-renderer konva
# or
npm install vsm-renderer konva
```

Konva is a peer dependency and must be installed separately.

---

## Quick start

```typescript
import { VsmRenderer } from 'vsm-renderer';
import type { VsmSystem, VsmEvent } from 'vsm-renderer';

const renderer = new VsmRenderer({
  container: document.getElementById('canvas')!,
  system: myVsmData,
  onEvent: (event: VsmEvent) => {
    if (event.type === 'click:s1') {
      console.log('Unit clicked:', event.unit.name);
    }
  },
});
```

---

## Constructor options

All options are passed as a single object to `new VsmRenderer(options)`.

| Option               | Type                         | Required | Default         | Description                                                                                                       |
| -------------------- | ---------------------------- | -------- | --------------- | ----------------------------------------------------------------------------------------------------------------- |
| `container`          | `HTMLElement \| string`      | yes      | —               | DOM element or CSS selector (`'#my-div'`) that receives the canvas                                                |
| `system`             | `VsmSystem`                  | yes      | —               | Initial VSM data tree to render                                                                                   |
| `onEvent`            | `(event: VsmEvent) => void`  | no       | —               | Callback fired for every user interaction and lifecycle event                                                     |
| `channels`           | `Partial<ChannelVisibility>` | no       | all on except g | Initial channel visibility; omitted channels keep their defaults                                                  |
| `width`              | `number`                     | no       | `900`           | Canvas width in pixels                                                                                            |
| `height`             | `number`                     | no       | `1100`          | Canvas height in pixels                                                                                           |
| `levelLabel`         | `string`                     | no       | —               | Context label shown above the system name (e.g. the drilled-into unit name)                                       |
| `theme`              | `'light' \| 'dark'`          | no       | `'light'`       | Diagram color theme; change at runtime with `setTheme()`                                                          |
| `autoResize`         | `boolean`                    | no       | `false`         | Observe the container with a `ResizeObserver` and auto-call `resize()`                                            |
| `recursive`          | `boolean`                    | no       | `false`         | Show all recursion levels at once inside every holon; change with `setRecursive()`                                |
| `recursionDepth`     | `number`                     | no       | `Infinity`      | How many recursion levels are rendered inside each holon when `recursive` is on (default: the whole tree)         |
| `infiniteZoom`       | `boolean`                    | no       | `false`         | Unbounded zoom (no `MIN_ZOOM`/`MAX_ZOOM` clamp); change with `setInfiniteZoom()`                                  |
| `drillOnDoubleClick` | `boolean`                    | no       | `true`          | Double-clicking a holon drills into it; `false` keeps the rendered system (change with `setDrillOnDoubleClick()`) |
| `annotations`        | `VsmAnnotation[]`            | no       | `[]`            | Text boxes (instructions, hints) drawn on the diagram; change with `setAnnotations()`                             |

The container element will have `position: relative` set on it and will receive four injected children: the Konva `div.konvajs-content` wrapper, the controls overlay `div` (top-right), the system label overlay `div` (top-left) and the hover tooltip `div` (`role="tooltip"`, hidden until an element with a name or description is hovered).

---

## Public API

### `setSystem(system: VsmSystem): void`

Replace the rendered VSM with a new system and re-draw all layers.

```typescript
renderer.setSystem(unit.children!); // drill into sub-VSM
renderer.setSystem(parentSystem); // drill back up
```

The selection highlight is cleared automatically on each `setSystem` call. Note that `setSystem` does **not** push onto the internal breadcrumb stack — use `drillUp()` or respond to `drillDown` / `drillUp` events for stack-aware navigation. It does cut the stack back when `system` is one of its ancestors (a host navigating up through its own breadcrumbs or a "reset to root" button), so `drillUp()`, the up control and background double-click continue from the level actually shown.

### `drillUp(): void`

Navigate up one level in the internal breadcrumb stack. Pops the most recent ancestor, re-renders it, and emits `{ type: 'drillUp', path }` with the remaining stack. Does nothing if already at the root level.

```typescript
renderer.drillUp(); // go back to parent VSM
```

Double-clicking the canvas background also triggers `drillUp()` automatically when a stack is present, or resets the view when at root. The **up control** in the controls overlay (corner-arrow icon, below the recursion toggle) calls `drillUp()` too; it is disabled at the root level — useful in fullscreen, where the host's own navigation is hidden.

### `drillDown(index: number): void`

Navigate down into the S1 unit at `index` of the shown system, when it is a holon (has `children`): the current system is pushed onto the internal breadcrumb stack, the child system is rendered, and `{ type: 'drillDown', index, unit, path }` is emitted — exactly as when the unit is double-clicked. Does nothing for a unit without `children` or an index out of range. Works regardless of `drillOnDoubleClick`, which only governs double-clicks.

```typescript
renderer.drillDown(0); // into system.s1[0].children
```

The **down control** in the controls overlay (corner arrow pointing down, below the up control) opens a menu of the shown level's holons — row label ("1a") and name, the unit's `description` as hover text — and picking one calls `drillDown()`. Arrow keys move between items, Enter picks, Escape or a click outside closes. The control is disabled when the level has no holons.

### `setLevelLabel(label: string | null): void`

Update the context label shown above the system name in the top-left overlay. Pass `null` to revert to the single system-name-only display.

```typescript
// drill down
renderer.setSystem(unit.children!);
renderer.setLevelLabel(unit.name); // e.g. "Operations Unit A"

// navigate back up
renderer.setSystem(parentSystem);
renderer.setLevelLabel(null);
```

### `setChannels(channels: Partial<ChannelVisibility>): void`

Toggle channel visibility without a full re-render. Only the changed channels are updated.

```typescript
renderer.setChannels({ g: true }); // show algedonic bypass
renderer.setChannels({ b: false, c: false }); // hide audit + deps
```

Channel IDs: `a` environmental overlaps, `b` S3\* audit, `c` op dependencies, `d` resource bargain, `e` command, `f` S2 coordination, `g` algedonic bypass.

### `zoomIn(factor?: number): void`

Scale the canvas up by `factor` (default `1.4`). Clamped to `MAX_ZOOM = 6`, unless `infiniteZoom` is on (see `setInfiniteZoom()`), in which case zoom is effectively unbounded. Wheel zoom and the zoom buttons share the same internal zoom state, so they compose.

### `zoomOut(factor?: number): void`

Scale the canvas down by `factor` (default `1.4`). Clamped to `MIN_ZOOM = 0.1`, unless `infiniteZoom` is on.

### `setRecursive(recursive: boolean): void`

Toggle **recursive mode**: show all recursion levels at once instead of only via drill-down. When on, every holon (S1 unit with `children`) is drawn as a _filled holon glyph_: the op circle keeps its position `(CIRCLE_X, rowY)` but is enlarged to `HOLON_OPS_R`, and the management square is replaced by a frame rotated by `HOLON_ROTATION` (45° clockwise) whose centre lies on the circle's vertical rotated by the same angle — circle and frame share one axis, joined by a connector. The frame shows the child metasystem (S5/S4/S3 bars and the spine connectors between them) at the fixed scale `HOLON_META_SCALE`, running along the axis with S3 next to the circle. The circle shows the child's S1 units — laid out by the very same rule one level deeper — scaled so their minimal enclosing circle fits inside, upright. Small S3\* ▽ and S2 △ markers sit in the gap between circle and frame — S3\* left of the connector pointing at the circle, S2 right of it pointing at the frame (`HOLON_TRIANGLE_*`). The glyph therefore has the same shape and screen orientation at every level: zooming into any holon looks like the level above. All unit geometry comes from one pure recursive pass, `layoutUnits(system, depth)` in `src/layout/holon.ts`; the channel attachment points (audit and coordination rungs, dependency waves, algedonic origin), the eye-loops and the click highlight read the same glyphs, so they always match what is drawn and neighbouring S1 rows never overlap. Inside a holon only channel c (operational dependencies) is drawn; channels to S2, S3\* and the environment, the environment layer and the S5 arms/homeostat are not. Recursion continues up to `recursionDepth` levels. **Level of detail:** a holon's interior is built only when its op circle is at least `HOLON_LOD_MIN_PX` device pixels in radius (CSS size × canvas pixel ratio, so a 3× screen shows deeper levels than a 1× screen at the same zoom) and the holon is within the viewport (plus a 25% margin); interiors that leave the viewport are hidden, and those that shrink below half the threshold are freed. The decision is the pure function `holonDetail()` (`src/layout/lod.ts`), applied on every render, zoom, pan and resize — the walk only descends into shown holons, so the per-frame cost follows what is visible, not the size of the tree. **Interaction:** everything drawn inside a holon is interactive like the top level — the child S1 units in the op circle, the child S5/S4/S3 bars in the frame, and the S3\* / S2 markers in the gap (which stand for the child system's S3\* / S2). Their events carry `holonPath` (see [Clicks inside holons](#clicks-inside-holons-holonpath)); click handlers stop bubbling, so the innermost element wins over the holon unit around it, and the click highlight follows the element into its holon. Re-renders the diagram (no-op when the value is unchanged); drill-down/up navigation keeps working (see `setDrillOnDoubleClick()`). Default `false`.

The **recursion toggle** in the controls overlay (layers icon, shown pressed while recursive mode is on) switches the mode too — handy in fullscreen — and emits `{ type: 'recursiveChange', recursive }` so a host with its own toggle can stay in sync; `setRecursive()` itself emits nothing.

Enabling recursive mode also enables infinite zoom (deep nesting levels are sub-pixel at the default `MAX_ZOOM` clamp); disabling it restores the clamp unless `infiniteZoom` was set explicitly. Unit outlines use constant-width strokes under zoom, so nested levels stay crisp when zoomed in far.

```typescript
renderer.setRecursive(true); // fractal view of the whole hierarchy
renderer.setRecursive(false); // back to drill-down-only
```

### `setRecursionDepth(depth: number): void`

Set how many recursion levels are rendered inside each holon in recursive mode. Default `Infinity` — the whole tree: holon interiors are laid out and drawn only as they become visible (see level of detail above), shared sub-systems are not expanded up front, and a system that contains itself is not expanded again, so no cap is needed. Pass a number to show fewer levels. Re-renders the diagram.

### `setInfiniteZoom(infinite: boolean): void`

Toggle infinite zoom: `zoomIn()` / `zoomOut()` and the mouse wheel are no longer clamped to `MIN_ZOOM`/`MAX_ZOOM` (kept only within a numerically safe range), so deeply nested recursion levels can be reached by zooming in. Turning it off clamps the current zoom back into the default range. Useful together with `setRecursive(true)`.

### `setDrillOnDoubleClick(enabled: boolean): void`

Turn drill-down on double-click on or off (default on). When off, double-clicking a holon only emits `dblclick:s1` and the rendered system stays — useful for a host that shows the whole hierarchy in recursive mode and edits nested elements in place. When on, double-clicking a holon nested in other holons drills into it with every system in between pushed onto the breadcrumb stack, so `drillUp()` climbs back one level at a time.

### `fitView(): void`

Reset zoom to 1× and pan to origin (top-left of canvas aligns with container).

### `resetView(): void`

Alias for `fitView()`.

### `resize(width?: number, height?: number): void`

Resize the canvas stage and re-center the diagram. Call this when the container changes size (window resize, browser fullscreen, sidebar collapse). With no arguments the stage is sized to the container's current `clientWidth` / `clientHeight`; when the container reports zero (e.g. while hidden) the current dimension is kept.

```typescript
const ro = new ResizeObserver(() => renderer.resize());
ro.observe(container);
// or simply: new VsmRenderer({ container, system, autoResize: true })
```

Zoom and vertical pan are preserved; horizontal pan is re-centered so the diagram spine (`SPINE_X`) stays centered in the new width. The built-in fullscreen toggle calls `resize()` automatically on `fullscreenchange`.

### `setAnnotations(annotations: VsmAnnotation[]): void`

Replace the text boxes drawn on top of the diagram — instructions, hints or notes. The host says **what** to show and **where**; the renderer decides **how**:

- each `VsmAnnotation` is `{ text, x, y }` — the text and the centre of its box in **diagram coordinates**, the same space as the exported layout constants (`S5`, `S2`, `CIRCLE_X`, `rowY(i)`, …; viewBox 0 0 900 1100). Boxes therefore pan and zoom with the diagram, and can be placed relative to any element;
- font (`ANNOTATION_FONT_SIZE` = 12), padding (`ANNOTATION_PADDING` = 8), border, corner radius and colors (theme-aware) are fixed by the library; the box is as wide as the longest line, at most `ANNOTATION_MAX_WIDTH` (240, padding included) — longer lines wrap at word boundaries, `\n` starts a new line — and as tall as the resulting lines;
- boxes sit on their own layer above the diagram and do not catch pointer events, so elements underneath stay clickable;
- they stay across `setSystem()` / `setTheme()` / `setRecursive()` calls; pass `[]` to remove them. Entries with blank text or non-finite coordinates are skipped.

```typescript
import { S2, S5, SPINE_X } from '@captador/vsm-renderer';

renderer.setAnnotations([
  { text: 'Hover S2–S5 for descriptions', x: SPINE_X, y: S5.y - 20 },
  { text: 'Coordination rules live here', x: S2.cx, y: S2.botY + 40 },
]);
```

### `destroy(): void`

Tear down the Konva stage, disconnect the container `ResizeObserver` (if `autoResize` was enabled), remove the controls, system-label and tooltip overlay DOM elements, and de-register all event listeners. Call this in framework cleanup hooks (React `useEffect` return, Vue `onUnmounted`, etc.).

```typescript
useEffect(() => {
  const renderer = new VsmRenderer({ ... });
  return () => renderer.destroy();
}, []);
```

---

## Event system

All events are delivered via the `onEvent` callback. The `VsmEvent` union type is exported and fully discriminated by `type`.

### Interaction events

| `event.type`          | Extra fields                    | Fired when                                     |
| --------------------- | ------------------------------- | ---------------------------------------------- |
| `click:s5`            | `id: string`                    | User clicks the S5 bar                         |
| `click:s4`            | `id: string`                    | User clicks the S4 bar                         |
| `click:s3`            | `id: string`                    | User clicks the S3 bar                         |
| `click:s3star`        | `id: string`                    | User clicks the S3\* triangle                  |
| `click:s2`            | `id: string`                    | User clicks the S2 triangle                    |
| `click:s1`            | `index: number`, `unit: S1Unit` | User clicks an S1 unit (op circle or mgmt box) |
| `click:env`           | `index: number`, `env: EnvBlob` | User clicks an S1 sub-environment blob         |
| `click:futureEnv`     | `id: string`                    | User clicks the future-environment blob        |
| `click:background`    | —                               | User clicks empty canvas space                 |
| `click:channel`       | `channel: ChannelId`            | Reserved; not currently emitted                |
| `dblclick:s5`         | `id: string`                    | User double-clicks the S5 bar                  |
| `dblclick:s4`         | `id: string`                    | User double-clicks the S4 bar                  |
| `dblclick:s3`         | `id: string`                    | User double-clicks the S3 bar                  |
| `dblclick:s3star`     | `id: string`                    | User double-clicks the S3\* triangle           |
| `dblclick:s2`         | `id: string`                    | User double-clicks the S2 triangle             |
| `dblclick:s1`         | `index: number`, `unit: S1Unit` | User double-clicks an S1 unit                  |
| `dblclick:env`        | `index: number`, `env: EnvBlob` | User double-clicks a sub-environment blob      |
| `dblclick:futureEnv`  | `id: string`                    | User double-clicks the future-environment blob |
| `dblclick:background` | —                               | User double-clicks empty canvas space          |

### Navigation events

The renderer manages its own internal breadcrumb stack. Navigation events are emitted after the renderer has already transitioned to the new system.

| `event.type`      | Extra fields                                         | Fired when                                                                |
| ----------------- | ---------------------------------------------------- | ------------------------------------------------------------------------- |
| `drillDown`       | `index: number`, `unit: S1Unit`, `path: VsmSystem[]` | A holon S1 unit was double-clicked; renderer drilled into `unit.children` |
| `drillUp`         | `path: VsmSystem[]`                                  | `drillUp()` was called (or canvas was double-clicked at non-root level)   |
| `recursiveChange` | `recursive: boolean`                                 | The user toggled recursive mode with the control next to the zoom buttons |

`path` is the breadcrumb stack **after** the transition — an empty array means the root is now active.

### Clicks inside holons (`holonPath`)

In recursive mode the S1 units, the S5/S4/S3 bars and the S3\* / S2 markers inside filled holons emit the same events as at the top level (`click:s1`, `click:s5`, `dblclick:s3`, …, and `drillDown`), with one extra field:

```typescript
holonPath?: { index: number; unit: S1Unit }[]; // HolonPath
```

It lists the holons from the rendered system down to the system the element belongs to, outermost first; `index` / `id` / `unit` of the event are relative to that system. Top-level events have no `holonPath`.

```typescript
onEvent(event) {
  if (event.type === 'click:s5') {
    const path = event.holonPath ?? [];
    // the system whose S5 was clicked
    const system = path.length ? path[path.length - 1].unit.children! : rootSystem;
    openPanel(system.id, 's5');
  }
}
```

### Lifecycle events

| `event.type` | Fired when                                    |
| ------------ | --------------------------------------------- |
| `ready`      | Renderer fully initialised after construction |

### Navigation pattern

The renderer maintains its own breadcrumb stack internally. The host application can listen to `drillDown` and `drillUp` events to mirror that state (e.g. for a breadcrumb UI), but does not need to call `setSystem` in response — the renderer has already transitioned.

```typescript
const renderer = new VsmRenderer({
  container,
  system: rootSystem,
  onEvent(event) {
    if (event.type === 'drillDown') {
      // event.path reflects the updated stack after drilling in
      setBreadcrumbs(event.path);
      renderer.setLevelLabel(event.unit.name);
    }
    if (event.type === 'drillUp') {
      setBreadcrumbs(event.path);
      renderer.setLevelLabel(event.path.at(-1)?.name ?? null);
    }
  },
});
```

To drill down programmatically (without a double-click):

```typescript
// renderer handles the stack and re-render internally
renderer.setSystem(unit.children!);
renderer.setLevelLabel(unit.name);
```

---

## Data types

### `VsmSystem`

```typescript
interface VsmSystem {
  id: string;
  name: string;
  s1: S1Unit[]; // ≥ 1 operational units
  metasystem: Metasystem; // exactly one S2, S3, S3*, S4, S5
  /**
   * Parallel to s1[] for mapped units. Extra entries (index ≥ s1.length)
   * render as not-mapped complexity slices — distinct style, no eye-loops.
   * Minimum length: s1.length.
   */
  environments: EnvBlob[];
  futureEnvironment: FutureEnvironment;
}
```

### `S1Unit`

```typescript
interface S1Unit {
  id: string;
  name: string;
  description?: string;
  operation: { id: string };
  management: { id: string };
  children?: VsmSystem; // present → unit is a holon (drillable)
}
```

Units with `children` are rendered with a thicker border (stroke ~3.5 px vs ~2 px) to signal drillability without an explicit icon.

`name` is drawn in the management square (truncated with "…"); hovering the unit shows a tooltip with the full name (or its row label "1a", "1b", … when empty) over the optional `description`.

### `Metasystem`

```typescript
interface MetasystemNode {
  id: string;
  name?: string;
  description?: string;
}

interface Metasystem {
  s2: MetasystemNode;
  s3: MetasystemNode;
  s3star: MetasystemNode;
  s4: MetasystemNode;
  s5: MetasystemNode;
}
```

`name` and `description` are optional on every metasystem function:

- `name` is drawn on the diagram — inside the S5/S4/S3 bar, right of its number (dark text, word-wrapped, truncated with "…"), and as a caption to the right of the S3\* ▽ and S2 △ triangles, which have no room inside (between the triangle and the S3 bar or the canvas edge; theme-aware color). Inside filled holons (recursive mode) the names show in the mini bars too; triangle captions are clipped out there, like the triangles.
- Hovering an element that has a name or description shows a tooltip: the name in bold (or "System 5" etc. when only a description is given) over the description. The S3\* ▽ / S2 △ markers of a filled holon show the child system's tooltip.
- Without either, the element looks as before — number only, no tooltip.

### `VsmAnnotation`

```typescript
interface VsmAnnotation {
  text: string;
  x: number; // box centre, diagram coordinates
  y: number;
}
```

See [`setAnnotations()`](#setannotationsannotations-vsmannotation-void).

### `EnvBlob`

```typescript
interface EnvBlob {
  id: string;
  s1Id?: string; // ID of the mapped S1 unit; omit for not-mapped slices
  name?: string;
  description?: string;
}
```

`name` (or `id` when empty) is drawn on a mapped blob in white, truncated with "…". A not-mapped slice shows its "?" marker with the `name` under it (or the marker alone when unnamed); only the slice's shape is faded, and the "?" and name use the theme-aware `caption` color, so they stay readable in both themes. Hovering any blob shows a tooltip with the full name over the optional `description`.

### `FutureEnvironment`

```typescript
interface FutureEnvironment {
  id: string;
  name?: string;
  description?: string;
}
```

Nothing is drawn on the future-environment blob; when it has a `name` or `description`, hovering it shows them in a tooltip (title "Future environment" when only a description is given).

### `ChannelVisibility`

```typescript
type ChannelId = 'a' | 'b' | 'c' | 'd' | 'e' | 'f' | 'g';
type ChannelVisibility = Record<ChannelId, boolean>;
```

Default: `{ a: true, b: true, c: true, d: true, e: true, f: true, g: false }`.

---

## Konva layer architecture

The renderer uses **seven Konva layers** stacked bottom-to-top:

| Layer         | Renderer module      | Contents                                                                                        |
| ------------- | -------------------- | ----------------------------------------------------------------------------------------------- |
| `env`         | EnvironmentRenderer  | Outer silhouette, future-env blob, sub-env blobs, eye-loops (circle end follows the unit glyph) |
| `channels`    | ChannelRenderer      | Seven channel groups (a–g), each a `Konva.Group`                                                |
| `meta`        | MetasystemRenderer   | S5/S4/S3 bars with names, S3\*/S2 triangles with captions, spine connectors, elbow feeds        |
| `units`       | UnitsRenderer        | S1 op circles, mgmt rects, diagonal connectors, labels                                          |
| `top`         | TopLayerRenderer     | S5 dampening arms, S3↔S4 homeostat arrows                                                       |
| `annotations` | AnnotationRenderer   | Host text boxes (`VsmAnnotation`); not listening                                                |
| `selection`   | VsmRenderer (inline) | Dashed-border highlight shapes for the selected element                                         |

All seven layers are added to a single `Konva.Stage`. The selection layer is the topmost so highlights are never obscured.

### Key Konva patterns

**Hit detection opt-out.** Decorative shapes (connector lines, labels, info text) use `listening: false` so they do not consume pointer events. Only the interactive group or shape receives events.

**Group-level events.** Each interactive element is wrapped in a `Konva.Group`. Event handlers are attached to the group rather than individual shapes, so click and hover events fire regardless of which child shape the cursor is over.

**batchDraw for hover.** Hover handlers call `layer.batchDraw()` after changing a fill, which coalesces redraws within a single frame — avoiding multiple canvas flushes per event.

**Hover tooltip (DOM overlay).** Hoverable elements carry their tooltip content as a Konva attribute (`vsmTooltip`, set via `tooltipAttrs()` in `src/renderers/tooltip.ts`) instead of handling the tooltip themselves: S1 unit groups carry the unit's full name (or its row label, "1a"…) and description, env blobs their name (or id) and description, metasystem elements and the future environment their name and description when they have one. `VsmRenderer` listens to the stage's `mousemove`, walks up from the hit shape to the nearest marked node (`findTooltip()` — so the innermost element wins, also inside nested holon windows: a unit inside a holon over the holon) and shows one shared `<div role="tooltip">` right of the node's outline, flipping to the left at the container's right edge. The outline (`tooltipAnchorRect()`) is the union of the node's direct child shapes; nested groups — a filled holon's clipped windows, which Konva measures without their clip — are left out. Being DOM, the tooltip keeps a constant screen size at any zoom and is never clipped by the canvas. It hides on `mouseleave`, drag, zoom and re-render.

**Selection layer pattern.** Rather than tracking and restoring the previous fill of selected shapes, the renderer draws fresh overlay shapes (dashed `Konva.Rect`, `Konva.Circle`, `Konva.Line`) on the dedicated `selectionLayer`. Clearing selection destroys those overlay shapes — the underlying elements are untouched.

**Channel groups.** Each channel (a–g) is a `Konva.Group` stored in `channelGroups`. `setChannels()` toggles `group.visible()` without re-rendering, keeping channel show/hide at O(1).

**Controls overlay.** Zoom/pan controls are plain DOM `<button>` elements appended to the container element (not Konva shapes), positioned `position: absolute; top: 16px; right: 16px` so they remain fixed in the container viewport regardless of canvas pan/zoom transforms: zoom in, zoom out, 1:1, fullscreen, then — after a small gap — the recursion toggle (`data-control="recursion"`, `aria-pressed` while on), up one level (`data-control="up"`, disabled at the root) and drill down (`data-control="down"`, `aria-haspopup="menu"`; opens a `role="menu"` list of the level's holons, disabled when there are none). Because they live in the container, they stay available in fullscreen. Fullscreen uses the browser Fullscreen API; the `fullscreenchange` event listener is cleaned up in `destroy()`.

**System label overlay.** A `<div>` injected at `top: 12px; left: 12px` displays the current system name. When `levelLabel` is set it shows two lines: the label (bold navy, 14 px) and `system.name` (grey, 11 px). Updated on every `setSystem` / `setLevelLabel` call without touching the Konva stage.

---

## Layout constants (`src/layout/constants.ts`)

Key values driving the coordinate system:

| Constant                  | Value                                    | Description                                                         |
| ------------------------- | ---------------------------------------- | ------------------------------------------------------------------- |
| `CANVAS_WIDTH`            | `900`                                    | Default stage width                                                 |
| `CANVAS_HEIGHT`           | `1100`                                   | Default stage height                                                |
| `S5`                      | `{ x:493, y:42, width:150, height:46 }`  | S5 bar bounding box (top-left corner)                               |
| `S4`                      | `{ x:493, y:112, width:150, height:38 }` | S4 bar bounding box                                                 |
| `S3`                      | `{ x:493, y:194, width:150, height:48 }` | S3 bar bounding box                                                 |
| `S3STAR`                  | `{ cx:360, topY:230, botY:285 }`         | S3\* inverted triangle geometry                                     |
| `S2`                      | `{ cx:748, topY:230, botY:285 }`         | S2 upward triangle geometry                                         |
| `CIRCLE_X`                | `490`                                    | X centre of S1 operation circles                                    |
| `CIRCLE_R`                | `25`                                     | Radius of S1 operation circles                                      |
| `SQ_CX`                   | `568`                                    | X centre of S1 management squares                                   |
| `SQ_W`                    | `102`                                    | Width of S1 management squares                                      |
| `SQ_H`                    | `48`                                     | Height of S1 management squares                                     |
| `S1_MGMT_DY`              | `48`                                     | Vertical offset: mgmt square above op circle                        |
| `SPINE_X`                 | `568`                                    | Metasystem spine X (S5/S4/S3 bars centred on)                       |
| `CMD_L`                   | `561`                                    | Left command line X (channel e spine)                               |
| `CMD_R`                   | `575`                                    | Right resource line X (channel d spine)                             |
| `AUDIT_X`                 | `458`                                    | S3\* audit drop line X (channel b)                                  |
| `LADDER_L`                | `680`                                    | Left edge of S2 coordination ladder (channel f)                     |
| `LADDER_R`                | `702`                                    | Right edge of S2 coordination ladder (channel f)                    |
| `ROW_0`                   | `380`                                    | Y of the first S1 row (index 0)                                     |
| `ROW_H`                   | `112`                                    | Vertical step between consecutive S1 rows                           |
| `ENV_X`                   | `200`                                    | X centre of the environment column                                  |
| `MAX_ZOOM`                | `6`                                      | Maximum zoom factor                                                 |
| `MIN_ZOOM`                | `0.1`                                    | Minimum zoom factor                                                 |
| `MAX_INF_ZOOM`            | `1e9`                                    | Upper zoom bound when `infiniteZoom` is on                          |
| `MIN_INF_ZOOM`            | `1e-9`                                   | Lower zoom bound when `infiniteZoom` is on                          |
| `DEFAULT_RECURSION_DEPTH` | `Infinity`                               | Default recursion levels rendered in `recursive` mode (whole tree)  |
| `MINI_FRAME_PAD`          | `12`                                     | Vertical padding around the S5/S4/S3 bars in a holon's frame        |
| `MINI_FRAME_PAD_X`        | `12`                                     | Horizontal padding around the S5/S4/S3 bars in a holon's frame      |
| `HOLON_ROTATION`          | `45`                                     | Holon axis angle (clockwise): frame position and rotation           |
| `HOLON_OPS_R`             | `44`                                     | Op-circle radius of a filled holon                                  |
| `HOLON_META_SCALE`        | `0.3`                                    | Scale of the child metasystem inside a holon's frame                |
| `HOLON_GAP`               | `10`                                     | Gap along the axis between a holon's circle and frame               |
| `HOLON_OPS_INSET`         | `3`                                      | Inset between a holon's circle outline and the child units inside   |
| `HOLON_TRIANGLE_W` / `_H` | `11` / `10`                              | Size of the S3\* / S2 markers in a holon's circle–frame gap         |
| `HOLON_TRIANGLE_AXIAL`    | `46`                                     | Marker distance along the holon axis from the circle centre         |
| `HOLON_TRIANGLE_SIDE`     | `29`                                     | Marker offset from the axis (S3\* left, S2 right)                   |
| `HOLON_LOD_MIN_PX`        | `10`                                     | Op-circle radius (device px) from which a holon's interior is drawn |

Row Y coordinates are computed by `rowY(i) = ROW_0 + i * ROW_H`. Management square Y centre is `rowY(i) - S1_MGMT_DY`.

---

## Source tree

```
src/
├── VsmRenderer.ts           # Public class; stage, layers, zoom/pan, selection, controls
├── index.ts                 # Public API exports
├── types.ts                 # VsmSystem, VsmEvent, VsmRendererOptions and related types
├── layout/
│   ├── constants.ts         # All numeric layout constants
│   ├── rows.ts              # rowY() helper
│   ├── holon.ts             # Pure recursive S1 glyph layout (plain units + filled holons)
│   ├── lod.ts               # Level of detail: which holon interiors to draw for a viewport
│   └── index.ts             # Re-exports constants, rows, holon + row/canvas helpers
├── renderers/
│   ├── ChannelRenderer.ts   # Channels a–g as Konva.Groups
│   ├── EnvironmentRenderer.ts # Environment blobs, eye-loops
│   ├── MetasystemRenderer.ts  # S2–S5 bars, triangles, spine connectors
│   ├── RecursionRenderer.ts   # Filled-holon windows (recursive mode): child S1s in the op circle, child S5/S4/S3 in the frame; viewport-driven building
│   ├── TopLayerRenderer.ts    # S5 arms, homeostat arrows
│   └── UnitsRenderer.ts       # S1 circles, squares, diagonal lines, labels
└── utils/
    ├── geometry.ts          # blob(), wave(), envSilhouette() shape generators
    └── palette.ts           # COLORS map and lightenHex() utility
```
