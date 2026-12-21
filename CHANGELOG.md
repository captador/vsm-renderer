# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [Unreleased]

### Fixed

- Wheel zoom now scales proportionally to the scroll delta instead of a fixed ±10% per event, so macOS trackpad two-finger pinch/scroll zooms smoothly instead of accelerating explosively; a standard mouse notch zooms ~20%

### Added

- Metasystem names on the diagram: a metasystem function's `name` is drawn inside the S5/S4/S3 bar (right of its number) and as a caption to the right of the S3\* ▽ / S2 △ triangle, which have no room inside. Also inside filled holons in recursive mode
- `description` on metasystem functions (new exported type `MetasystemNode` — `{ id, name?, description? }`) and hover tooltips: hovering S5/S4/S3/S3\*/S2 — or a filled holon's S3\* / S2 marker, at any depth — shows the name over the description in a DOM tooltip next to the element (constant screen size at any zoom; flips left at the container edge). Elements without name and description look and behave as before
- Environments get hover tooltips too, with the new optional `EnvBlob.description` / `FutureEnvironment.description`: every env blob shows its name (or id) over its description — also not-mapped "?" slices — and the future environment shows its name and description when it has one
- Not-mapped environment slices show their `name` under the "?" marker (before: the marker only). Only the slice's shape is faded now; the "?" and the name use the theme-aware `caption` color, so both stay readable in light and dark themes. Unnamed slices still show the marker alone
- Annotations: `annotations` option / `setAnnotations()` draws host-supplied text boxes (instructions, hints, notes) above the diagram. Each `VsmAnnotation` is `{ text, x, y }` — the box centre in diagram coordinates, so boxes pan and zoom with the diagram; the library sets font, padding, border and theme colors and sizes the box to the text (wrapping at `ANNOTATION_MAX_WIDTH`). Boxes don't catch pointer events and persist across `setSystem()`. New exported constants `ANNOTATION_FONT_SIZE`, `ANNOTATION_PADDING`, `ANNOTATION_MAX_WIDTH`; new palette keys `caption`, `noteFill`, `noteStroke`, `noteText`
- Controls overlay: a recursion-levels toggle (shown pressed while recursive mode is on; emits the new `recursiveChange` event so a host's own toggle can follow) an up-one-level button (like double-clicking the background; disabled at the root level) and a drill-down button that opens a menu of the shown level's holons (row label + name; arrow keys / Enter / Escape; disabled when there are none), below the fullscreen button — so navigation works in fullscreen, where the host UI is hidden
- `drillDown(index)`: drill into `system.s1[index]` when it is a holon — the counterpart of `drillUp()`, emitting the same `drillDown` event as a double-click; independent of `drillOnDoubleClick`
- Demo app: metasystem descriptions and an "Instructions" toggle using `setAnnotations()`; the sidebar recursion toggle follows the canvas control

- Clicks across recursion levels: in recursive mode the S1 units, the S5/S4/S3 bars and the S3\* ▽ / S2 △ markers inside filled holons are interactive at every depth. Their events keep the usual types (`click:s1`, `click:s5`, … and the `dblclick:*` variants) and add `holonPath` — the chain of holons (`{ index, unit }`, outermost first) from the rendered system down to the system the element belongs to; `index` / `id` are relative to that system. Top-level events carry no `holonPath`. The click highlight follows the element into its holon (constant-width outline). New exported types `HolonPath` / `HolonPathStep`
- `drillOnDoubleClick` option / `setDrillOnDoubleClick()` (default `true`): set `false` to keep the rendered system in place on double-click (only `dblclick:s1` is emitted) — for hosts that show the whole hierarchy in recursive mode and edit nested elements in place
- Recursive mode (`recursive` option / `setRecursive()`): every holon is drawn as a _filled holon glyph_ — an enlarged op circle (`HOLON_OPS_R`) holding the child's S1 units and a management frame holding the child S5/S4/S3 bars, with S3\* ▽ and S2 △ markers in the gap between them, the frame centred on the circle's vertical rotated by `HOLON_ROTATION` (45° clockwise) with the bars running along that axis (S3 next to the circle). The glyph has the same shape and screen orientation at every level, so zooming into any holon looks like the level above; recursion runs for `recursionDepth` levels (default `Infinity` — the whole tree). Geometry comes from one pure recursive layout pass (`layoutUnits()` in `layout/holon.ts`) shared by the renderers, the channel attachment points (audit/coordination rungs, dependency waves, algedonic origin), the eye-loops and the click highlight, so they always match the drawn shape and neighbouring rows never overlap. Enabling recursive mode auto-enables infinite zoom; unit outlines keep constant width under zoom
- Level of detail in recursive mode: a holon's interior is built only when its op circle is at least `HOLON_LOD_MIN_PX` device pixels in radius (CSS size × pixel ratio, so high-DPI screens show deeper levels at the same zoom) and the holon is near the viewport; interiors are built, hidden or freed as you zoom and pan, so drawing cost follows what is visible rather than the size of the tree
- Lazy holon layout: a holon's child layout is computed only when the holon is first drawn, so the cost of recursive mode follows what is on screen — not the size of the tree — and sub-systems shared by several units are not expanded up front; a system that contains itself (a cycle in the data) is drawn as a plain unit instead of recursing forever. `recursionDepth` therefore defaults to `Infinity`
- Infinite zoom (`infiniteZoom` option / `setInfiniteZoom()`): unbounded `zoomIn`/`zoomOut`/wheel zoom beyond `MIN_ZOOM`/`MAX_ZOOM` for exploring deep recursion levels; wheel zoom now stays in sync with the zoom buttons
- Demo app: "Show all recursion levels" toggle with re-rendering, a recursion depth slider (`setRecursionDepth()`) and 11-level sample data
- Tests for recursive rendering and infinite zoom (`tests/recursion.test.ts`)
- Complete modular VSM renderer implementation
- Component-based renderers (Channel, Environment, Metasystem, TopLayer, Units)
- Main VsmRenderer class with zoom/pan, channel toggling
- Type definitions for VsmSystem, S1Unit, metasystem components
- Layout constants and geometry utilities
- Color palette from NOTATION.md specification
- Demo application with sample data and navigation
- Test suite for geometry, layout, palette
- README.md documentation
- CHANGELOG.md for tracking releases

### Changed

- `setSystem()` cuts the internal drill-down stack back when the new system is one of its ancestors (host breadcrumbs / "reset to root"), so `drillUp()`, the up control and background double-click continue from the level shown
- `setRecursive()` is a no-op when the value is unchanged

- S1 unit tooltips show the new optional `S1Unit.description` under the name, and use the same DOM tooltip as the metasystem elements instead of a `Konva.Label` on the units layer: constant screen size at any zoom (also for units inside holons in recursive mode), never covered by other layers, placed right of the unit's outline and flipped left at the container edge. The tooltip of a filled holon names the holon; a unit inside it shows its own name

- Recursive mode: a click inside a filled holon now reports the innermost element (with `holonPath`) instead of the top-level holon unit; the holon's S3\* / S2 markers report the child system's S3\* / S2. Click handlers stop event bubbling at the element that handles them. Double-clicking a nested holon drills into it with every level in between pushed onto the breadcrumb stack, so `drillUp()` climbs back one level at a time
- S1 unit outlines (op circles, management boxes, connectors) keep a constant screen width under zoom, in all modes
- Refactored from monolithic to modular architecture
- Replaced single renderer.ts with component renderers
- Restructured layout/ into constants.ts and index.ts
- Restructured utils/ with geometry.ts and palette.ts

### Fixed

- Dragging the canvas now updates the internal pan state, so the zoom buttons continue from the dragged position instead of jumping back
- Clicking an environment blob highlights it on the row it is drawn on (its mapped S1 unit's row, or below all S1 rows when unmapped) instead of the row at its position in `environments`
- TypeScript compilation errors
- Test import paths
- ShapeD precision formatting

---

## [0.1.0] - 2026-08-17

### Added

- Initial project setup with NOTATION.md and config files
- Package.json with pnpm configuration
- Vite, TypeScript, Vitest setup
- GitHub configuration

---

[Unreleased]: https://github.com/arsenykrasikov/vsm_render/compare/0.1.0...HEAD
[0.1.0]: https://github.com/arsenykrasikov/vsm_render/releases/tag/0.1.0
