# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [Unreleased]

### Added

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
