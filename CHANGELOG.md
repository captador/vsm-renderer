# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [Unreleased]

### Added

- Recursive mode (`recursive` option / `setRecursive()`): every holon's S1 box is filled with a miniature of its whole child VSM (channels, metasystem, units — same renderers as the top level, with circle and frame positioned exactly as in a one-level rendering (op circle at (CIRCLE_X, rowY), frame at the mgmt square) and rotated so its S3→ops axis lies exactly on that circle→square diagonal (anchored on the S3 bar centre); child S1s fit the parent op circle — enlarged to match the frame box — and the child's S5/S4/S3 bars sit in a rotated solid-white frame at the parent square — the frame deliberately excludes the S2/S3* triangles to stay small; the miniature is clipped to the union of circle and frame so rows never overlap), recursively for `recursionDepth` levels (default 10, `Infinity` allowed); zooming magnifies the miniature vector-crisp like the first level. Inside miniatures, env-bound channels (eye-loops, a, g) are skipped and the environment layer is skipped below `ENV_LAYER_MIN_DEPTH` remaining levels (default 3). Enabling recursive mode auto-enables infinite zoom; unit outlines keep constant width under zoom
- Infinite zoom (`infiniteZoom` option / `setInfiniteZoom()`): unbounded `zoomIn`/`zoomOut`/wheel zoom beyond `MIN_ZOOM`/`MAX_ZOOM` for exploring deep recursion levels; wheel zoom now stays in sync with the zoom buttons
- Demo app: "Show all recursion levels" toggle with re-rendering and 11-level sample data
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

- Refactored from monolithic to modular architecture
- Replaced single renderer.ts with component renderers
- Restructured layout/ into constants.ts and index.ts
- Restructured utils/ with geometry.ts and palette.ts

### Fixed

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
