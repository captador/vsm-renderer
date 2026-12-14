/**
 * RecursionRenderer
 * Renders a holon's (an S1 unit with `children`) interior when `recursive`
 * mode is on: the child system is drawn as a full miniature VSM diagram —
 * environment blobs (upper levels only), S5/S4/S3 bars, S2/S3* triangles,
 * channels (except the env-bound ones), S1 rows — using the very same layer
 * renderers as the top level, so the nested level is pixel-identical to the
 * first level, only scaled and rotated.
 *
 * The circle and the metasystem box of a filled holon are positioned exactly
 * as in a one-level rendering: op circle at (CIRCLE_X, rowY), frame at the
 * mgmt square (SQ_CX, rowY − S1_MGMT_DY). The miniature is rotated so its
 * ops → metasystem axis lies exactly on that circle→square diagonal, and anchored so
 * that:
 * - the child's S1 ops column lands inside the parent's op circle
 *   ("S1 of R-1 fits into the circle of R0 ops"), and
 * - the child's metasystem (the S5/S4/S3 bars) lands inside a rotated solid
 *   white frame box at the parent's management square. The frame deliberately
 *   excludes the S2/S3* triangles so the box stays small.
 * The parent's op circle is enlarged (in filled holons) to match the frame
 * box size, and the miniature is clipped to the union of that circle and the
 * frame, so nothing spills into neighbouring S1 rows. Channels that run to
 * the environment (eye-loops, channel a overlaps, channel g algedonic) are
 * skipped inside miniatures — the env column is clipped out of the ops box.
 * The environment layer is skipped below ENV_LAYER_MIN_DEPTH remaining
 * levels (sub-pixel noise down there).
 *
 * Recursion flows through renderUnitsLayer: every holon inside a miniature
 * gets its own miniature, down to `depth` levels. Miniatures are decorative:
 * listening is disabled on the whole subtree and their emit is a no-op, so
 * clicks/drills keep operating on the top-level units only.
 */

import Konva from 'konva';
import type { ChannelVisibility, S1Unit, VsmSystem } from '../types';
import type { Palette } from '../utils/palette';
import {
  CIRCLE_X,
  CIRCLE_R,
  SQ_CX,
  S1_MGMT_DY,
  S5,
  S3,
  ENV_LAYER_MIN_DEPTH,
  MINI_FRAME_PAD,
  MINI_FRAME_PAD_X,
  rowY,
} from '../layout';
import { renderEnvironmentLayer } from './EnvironmentRenderer';
import { renderChannelLayer } from './ChannelRenderer';
import { renderMetasystemLayer } from './MetasystemRenderer';
import { renderUnitsLayer } from './UnitsRenderer';
import { renderTopLayer } from './TopLayerRenderer';

export interface RecursionFillOptions {
  /** Remaining recursion levels. Values < 1 render nothing. */
  depth: number;
  channels: ChannelVisibility;
  colors: Palette;
}

/**
 * Offset from the op-circle centre to the mgmt-square centre — exactly the
 * positions used by a one-level rendering of the same unit.
 */
const SQ_DX = SQ_CX - CIRCLE_X; // 78
const SQ_DY = -S1_MGMT_DY; // -48

/** Canonical X of the S1 ops column (where the child's S1s live in the mini). */
const OPS_ANCHOR_X = CIRCLE_X; // 490

/**
 * Canonical bounding box of the metasystem management bars (S5/S4/S3) plus
 * padding. The rotated frame wraps only this box — the S2/S3* triangles sit
 * outside it. Wider in x (MINI_FRAME_PAD_X) so the S3–S4–S5 spine channels
 * and elbow stubs fit inside; short in y (MINI_FRAME_PAD) so the box doesn't
 * reach up into the parent S3 bar.
 */
const META_X0 = S5.x - MINI_FRAME_PAD_X;
const META_X1 = S5.x + S5.width + MINI_FRAME_PAD_X;
const META_Y0 = S5.y - MINI_FRAME_PAD;
const META_Y1 = S3.y + S3.height + MINI_FRAME_PAD;

/** Geometry of a holon's miniature, derived from the child system. */
export interface HolonMiniGeometry {
  /** Scale factor mapping canonical diagram coords into the parent unit. */
  fit: number;
  /** Rotation (degrees) aligning the mini's ops→metasystem axis with the parent diagonal. */
  rotationDeg: number;
  /** Radius of the parent op circle in filled mode (matched to the frame box). */
  opsR: number;
  /** Canonical Y of the child's S1 ops-column midpoint (the ops anchor). */
  opsAnchorY: number;
  /** Canonical centre of the metasystem bars bbox. */
  metaCX: number;
  metaCY: number;
  /** Metasystem bbox size in canonical px (incl. MINI_FRAME_PAD). */
  metaW: number;
  metaH: number;
}

/**
 * Compute the miniature transform for a child system: the child's S1 ops
 * column midpoint maps to the parent op-circle centre and the child's
 * metasystem bbox centre maps to the frame centre (the parent's mgmt-square
 * centre at (cx + SQ_DX, cy + SQ_DY) — exactly the positions a one-level
 * rendering uses, so the box centre lies on the circle→square diagonal),
 * and the rotation is chosen so the mini's ops→metasystem axis lies exactly
 * on that diagonal.
 * The ops circle radius is enlarged to match the rotated frame box's width.
 */
export function holonMiniGeometry(child: VsmSystem): HolonMiniGeometry {
  const n = Math.max(child.s1.length, 1);
  // S1 rows only — unmapped env slices stack below and must not shift the anchor
  const opsAnchorY = (rowY(0) + rowY(n - 1)) / 2;
  const metaCX = (META_X0 + META_X1) / 2;
  const metaCY = (META_Y0 + META_Y1) / 2;
  const metaW = META_X1 - META_X0;
  const metaH = META_Y1 - META_Y0;

  const parentDiag = Math.hypot(SQ_DX, SQ_DY);
  const canonDiag = Math.hypot(metaCX - OPS_ANCHOR_X, metaCY - opsAnchorY);
  const fit = canonDiag > 0 ? parentDiag / canonDiag : 0.3;
  const rotationDeg =
    ((Math.atan2(SQ_DY, SQ_DX) - Math.atan2(metaCY - opsAnchorY, metaCX - OPS_ANCHOR_X)) * 180) /
    Math.PI;

  // On-screen width of the rotated frame box; the ops circle matches it
  const rad = (rotationDeg * Math.PI) / 180;
  const frameW = (metaW * Math.abs(Math.cos(rad)) + metaH * Math.abs(Math.sin(rad))) * fit;
  const opsR = Math.max(CIRCLE_R, frameW / 2);

  return { fit, rotationDeg, opsR, opsAnchorY, metaCX, metaCY, metaW, metaH };
}

/**
 * Fill a holon unit with a miniature of its child VSM. `cx`/`cy` is the centre
 * of the unit's op circle in the current coordinate system (canonical at the
 * top level, miniature-local inside nested minis).
 *
 * @returns `true` when a fill was rendered (caller can then skip the name
 * label and the [+] marker, which the miniature replaces).
 */
export function renderHolonFill(
  parent: Konva.Container,
  unit: S1Unit,
  cx: number,
  cy: number,
  options: RecursionFillOptions
): boolean {
  const child = unit.children;
  if (!child || options.depth < 1) return false;

  const g = holonMiniGeometry(child);
  const { fit, rotationDeg, opsR, opsAnchorY, metaCX, metaCY, metaW, metaH } = g;

  // Mapper: canonical diagram coords → parent coords through the mini
  // transform (translate to parent circle centre, rotate, scale by fit,
  // pivot at the canonical ops anchor). Matches Konva's transform order.
  const rad = (rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const map = (px: number, py: number) => ({
    x: cx + fit * ((px - OPS_ANCHOR_X) * cos - (py - opsAnchorY) * sin),
    y: cy + fit * ((px - OPS_ANCHOR_X) * sin + (py - opsAnchorY) * cos),
  });

  // The rotated white frame around the child's metasystem. The group sits at
  // the mapped metasystem bbox centre (= the parent's mgmt square, exactly on
  // the circle→square diagonal used by one-level rendering) and the rect is
  // centred in the group, so the box itself is aligned with the ops circle.
  const frameC = map(metaCX, metaCY);
  const frame = new Konva.Group({
    x: frameC.x,
    y: frameC.y,
    rotation: rotationDeg,
    listening: false,
    name: 'holon-frame',
  });
  parent.add(frame);
  frame.add(
    new Konva.Rect({
      x: (-metaW * fit) / 2,
      y: (-metaH * fit) / 2,
      width: metaW * fit,
      height: metaH * fit,
      cornerRadius: 8,
      fill: options.colors.white,
      stroke: options.colors.stroke,
      strokeWidth: 1.5,
      strokeScaleEnabled: false,
      name: 'holon-box',
      listening: false,
    })
  );

  // Clip the miniature to the union of the (enlarged) parent op circle and
  // the rotated frame rect (both traced clockwise in y-down coords →
  // nonzero union).
  const mTL = map(META_X0, META_Y0);
  const mTR = map(META_X1, META_Y0);
  const mBR = map(META_X1, META_Y1);
  const mBL = map(META_X0, META_Y1);
  const clip = new Konva.Group({
    listening: false,
    clipFunc: (ctx: Konva.Context) => {
      ctx.moveTo(cx + opsR, cy);
      ctx.arc(cx, cy, Math.max(opsR, 0.01), 0, Math.PI * 2);
      ctx.moveTo(mTL.x, mTL.y);
      ctx.lineTo(mTR.x, mTR.y);
      ctx.lineTo(mBR.x, mBR.y);
      ctx.lineTo(mBL.x, mBL.y);
      ctx.closePath();
    },
  });
  parent.add(clip);

  // Inner group: canonical coords → parent coords. Positioned at the parent
  // op-circle centre with offset at the canonical ops anchor, so the child's
  // S1 ops column maps exactly into the parent circle.
  const inner = new Konva.Group({
    x: cx,
    y: cy,
    offsetX: OPS_ANCHOR_X,
    offsetY: opsAnchorY,
    scaleX: fit,
    scaleY: fit,
    rotation: rotationDeg,
  });
  clip.add(inner);

  // The layer renderers only use add() during render (batchDraw/getStage are
  // used in hover handlers, which never fire on non-listening minis), so a
  // tiny shim is enough to redirect them into the miniature group.
  const shim = {
    add: (node: Konva.Group | Konva.Shape) => {
      inner.add(node);
    },
  } as unknown as Konva.Layer;
  const noop = () => {};

  // Env blobs are the most shape-heavy layer and sub-pixel at deep mini
  // scales — skip them for low recursion levels. The eye-loops (S1↔env
  // arrows) are always skipped inside a miniature: the env column is clipped
  // out of the ops box, so those arrows would dangle into it.
  if (options.depth >= ENV_LAYER_MIN_DEPTH) {
    renderEnvironmentLayer(shim, child, noop, options.colors, { eyeLoops: false });
  }
  // Channels a (env overlaps) and g (algedonic bypass from the env column)
  // run to the environment — not needed inside the ops box either.
  renderChannelLayer(shim, child, { ...options.channels, a: false, g: false }, options.colors);
  renderMetasystemLayer(shim, child, noop, options.colors);
  renderUnitsLayer(shim, child, noop, options.colors, {
    depth: options.depth - 1,
    channels: options.channels,
  });
  renderTopLayer(shim, options.colors);

  disableListening(frame);
  disableListening(clip);
  return true;
}

/** Recursively set `listening(false)` on a whole subtree (mock-safe). */
function disableListening(node: unknown): void {
  if (!node || typeof node !== 'object') return;
  const n = node as Konva.Node & { getChildren?: () => Konva.Node[] };
  if (typeof n.listening === 'function') n.listening(false);
  else (n as unknown as { listening: boolean }).listening = false;
  const kids = typeof n.getChildren === 'function' ? n.getChildren() : [];
  for (const k of kids) disableListening(k);
}
