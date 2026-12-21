# VSM Renderer

A Konva-based TypeScript library for rendering [Viable System Model](https://en.wikipedia.org/wiki/Viable_system_model) (VSM) diagrams. Implements Beer's VSM notation with full recursion, channel toggling, zoom/pan, and click interaction.

Published as [`@captador/vsm-renderer`](https://www.npmjs.com/package/@captador/vsm-renderer) on the public [npm registry](https://www.npmjs.com/package/@captador/vsm-renderer) and on [GitHub Packages](https://github.com/captador/vsm-renderer/pkgs/npm/vsm-renderer).

## Demo

You can try it at [github pages](https://captador.github.io/vsm-renderer/) of this repo. Also sign up to https://viablesystemmodel.design for persisted storage of your models.

## Installation

From the public npm registry (no auth needed):

```bash
npm install @captador/vsm-renderer konva
```

Or from GitHub Packages — point the `@captador` scope at the GitHub registry and authenticate with a token that has `read:packages` (put this in your `~/.npmrc` or project `.npmrc`):

```
@captador:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=YOUR_GITHUB_TOKEN
```

```bash
npm install @captador/vsm-renderer@latest konva
```

Konva is a peer dependency and must be installed separately.

## Quick start

```typescript
import { VsmRenderer } from '@captador/vsm-renderer';
import type { VsmSystem, VsmEvent } from '@captador/vsm-renderer';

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

## Documentation

| Document                               | Description                                                    |
| -------------------------------------- | -------------------------------------------------------------- |
| [docs/DEVELOPER.md](docs/DEVELOPER.md) | Full API reference, event system, Konva internals              |
| [docs/NOTATION.md](docs/NOTATION.md)   | Opinionated rendering guide: shapes, colours, layout, channels |

## Features

- Full Beer-style VSM layout: S1–S5, S3\*, all 7 channels (a–g), environment column
- Recursive holons: S1 units can contain nested VSMs; thicker border signals drillability
- Recursive mode (`setRecursive(true)`): show all recursion levels at once — each holon is drawn as an enlarged op circle holding its child S1 units and a management frame, rotated 45° on the circle's axis, holding the child S5/S4/S3, with S3\* ▽ and S2 △ markers in the gap between them; the same holon shape repeats at every level, so zooming into any holon looks like the level above (no overlaps between S1 rows; channels, eye-loops and the click highlight follow the holon outline), recursively for `recursionDepth` levels (default `Infinity` — the whole tree). Level of detail keeps it fast: a holon's interior is only built once it is large enough on the physical screen (device pixels, so high-DPI screens show deeper levels) and near the viewport, and is built, hidden or freed as you zoom and pan. Recursive mode auto-enables `setInfiniteZoom` for unbounded zoom into deep levels
- Clicks across recursion levels: in recursive mode every S1 unit, S5/S4/S3 bar and S3\* / S2 marker inside a holon is clickable; its event carries `holonPath` — which holon, at any depth, the element belongs to — so a host can edit nested systems in place without navigating
- Internal drill-down stack: double-clicking a holon (or `drillDown(index)`) drills in; double-clicking the background drills up; `drillDown` / `drillUp` events keep the host in sync. Turn it off with `drillOnDoubleClick: false` to keep the full recursive view in place
- Channel toggling: each channel independently shown/hidden at O(1) cost
- Click and double-click events on every diagram element (metasystem bars, triangles, S1 units, env blobs, background)
- Level label overlay: shows the current system name and, when drilled in, the parent unit name
- Zoom / pan / fullscreen controls (DOM overlay, unaffected by canvas transforms), plus a recursion-levels toggle, an up-one-level button and a drill-down menu listing the level's holons — all usable in fullscreen
- Responsive sizing: `renderer.resize(width?, height?)` re-sizes the stage and re-centers the diagram (defaults to the container's `clientWidth`/`clientHeight`); pass `autoResize: true` to have the renderer observe the container with its own `ResizeObserver`, and the built-in fullscreen toggle re-fits automatically
- Click selection: dashed-border highlight on the active element
- Hover tooltips: S1 units, metasystem functions and environments show their `name` and `description` (full name, also when truncated on the diagram). One constant-size tooltip at any zoom, also for elements inside holons in recursive mode
- Metasystem names on the diagram: `name` is drawn inside the S5/S4/S3 bars and as a caption beside the S3\* ▽ / S2 △ triangles
- Annotations: `annotations` option / `setAnnotations()` draws host-supplied text boxes (instructions, hints) — the host gives text and box centre in diagram coordinates, the library sizes and styles the box

## Development

```bash
pnpm run dev          # Demo dev server
pnpm run build        # Build library + declarations
pnpm run pack:local   # Build + pack tarball for local testing
pnpm run typecheck    # Type check
pnpm run test         # Run tests
```

## License

EUPL-1.2
