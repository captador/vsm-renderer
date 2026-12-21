/**
 * VSM Renderer — Layout Constants
 * From vsm.html's L object and NOTATION.md §6 canonical layout.
 */

// ── Canvas ────────────────────────────────────────────────────────────────────

/** Default canvas width in pixels (portrait, viewBox 0 0 900 1100). */
export const CANVAS_WIDTH = 900;

/** Default canvas height in pixels (portrait, viewBox 0 0 900 1100). */
export const CANVAS_HEIGHT = 1100;

// ── Metasystem bars ───────────────────────────────────────────────────────────

/** Bounding box of the System 5 (Policy/Identity) bar. `x/y` is the top-left corner. */
export const S5 = { x: 493, y: 42, width: 150, height: 46 };

/** Bounding box of the System 4 (Intelligence) bar. `x/y` is the top-left corner. */
export const S4 = { x: 493, y: 112, width: 150, height: 38 };

/** Bounding box of the System 3 (Control) bar. `x/y` is the top-left corner. */
export const S3 = { x: 493, y: 194, width: 150, height: 48 };

/** Geometry of the S3* (Audit) inverted triangle ▽, tip pointing down, on the LEFT side.
 *  `cx` is the horizontal centre; `topY`/`botY` are the top and tip Y coordinates. */
export const S3STAR = { cx: 360, topY: 230, botY: 285 };

/** Geometry of the S2 (Coordination) upward triangle △, tip pointing up, on the RIGHT side.
 *  `cx` is the horizontal centre; `topY`/`botY` are the tip and base Y coordinates. */
export const S2 = { cx: 748, topY: 230, botY: 285 };

// ── S1 unit geometry ──────────────────────────────────────────────────────────

/** X coordinate of the centre of S1 operation circles. */
export const CIRCLE_X = 490;

/** Radius of S1 operation circles in pixels. */
export const CIRCLE_R = 25;

/** X coordinate of the centre of S1 management squares. */
export const SQ_CX = 568;

/** Width of S1 management squares in pixels. */
export const SQ_W = 102;

/** Height of S1 management squares in pixels. */
export const SQ_H = 48;

/** Vertical offset: each management square is this many pixels *above* its operation circle centre. */
export const S1_MGMT_DY = 48;

// ── Channel positions ─────────────────────────────────────────────────────────

/** X coordinate of the left command/intervention line (channel e). */
export const CMD_L = 561;

/** X coordinate of the right resource-bargain line (channel d). */
export const CMD_R = 575;

/** X coordinate of the vertical metasystem spine that S5/S4/S3 bars and management squares are centred on. */
export const SPINE_X = 568;

/** X coordinate of the S3* audit drop line (channel b). */
export const AUDIT_X = 458;

/** X coordinate of the left edge of the S2 coordination ladder (channel f). */
export const LADDER_L = 680;

/** X coordinate of the right edge of the S2 coordination ladder (channel f). */
export const LADDER_R = 702;

// ── Environment column ────────────────────────────────────────────────────────

/** X coordinate of the centre of the environment column (sub-env blobs and future env). */
export const ENV_X = 200;

// ── Row layout ────────────────────────────────────────────────────────────────

/** Y coordinate of the first S1 row (index 0). */
export const ROW_0 = 380;

/** Vertical step in pixels between consecutive S1 rows. */
export const ROW_H = 112;

// ── Viewport ──────────────────────────────────────────────────────────────────

/** Maximum zoom scale factor. */
export const MAX_ZOOM = 6;

/** Minimum zoom scale factor. */
export const MIN_ZOOM = 0.1;

// ── Recursion ─────────────────────────────────────────────────────────────────

/**
 * Default number of recursion levels rendered inside each holon when
 * `recursive` mode is on: the whole tree. The cost follows what is on
 * screen, not the tree size — holon interiors are laid out and drawn only
 * once they are large enough and near the viewport — and a system that
 * contains itself is not expanded again, so no cap is needed. Set a number
 * to show fewer levels.
 */
export const DEFAULT_RECURSION_DEPTH = Infinity;

/**
 * Vertical padding (child-canonical px) around the S5/S4/S3 bars inside the
 * rotated management frame of a filled holon.
 */
export const MINI_FRAME_PAD = 12;

/**
 * Horizontal padding (child-canonical px) around the S5/S4/S3 bars inside the
 * rotated management frame of a filled holon. Kept tight: the frame's width
 * runs across the 45° holon axis, so a wide frame would reach into the
 * neighbouring S1 rows.
 */
export const MINI_FRAME_PAD_X = 12;

/**
 * Rotation (degrees, clockwise) of a filled holon's axis: the management frame
 * sits on the op circle's vertical rotated by this angle (up-right of the
 * circle), and the child metasystem inside the frame runs along that axis
 * (S5 at the far end, S3 next to the circle). The same angle at every
 * recursion level.
 */
export const HOLON_ROTATION = 45;

/** Radius of a filled holon's op circle (replaces `CIRCLE_R` in recursive mode). */
export const HOLON_OPS_R = 44;

/**
 * Scale of the child metasystem inside a filled holon's management frame.
 * Fixed, so every frame has the same size at every recursion level.
 */
export const HOLON_META_SCALE = 0.3;

/** Gap along the holon axis between the op circle and the management frame. */
export const HOLON_GAP = 10;

/** Inset between the op circle outline and the child S1 units drawn inside it. */
export const HOLON_OPS_INSET = 3;

/** Base width of the S3* ▽ and S2 △ markers in a filled holon's circle–frame gap. */
export const HOLON_TRIANGLE_W = 11;

/** Height of the S3* ▽ and S2 △ markers in a filled holon's circle–frame gap. */
export const HOLON_TRIANGLE_H = 10;

/**
 * Distance along the holon axis from the op-circle centre to the centres of
 * the S3* / S2 markers — just past the circle edge, inside the gap.
 */
export const HOLON_TRIANGLE_AXIAL = 46;

/**
 * Sideways offset of the S3* / S2 markers from the holon axis: S3* on the
 * left of the connector, S2 on the right, as in the one-level layout.
 */
export const HOLON_TRIANGLE_SIDE = 29;

/**
 * Level of detail: a filled holon's interior (child S1 units and child
 * metasystem) is drawn only while its op circle is at least this many
 * **device** pixels in radius on screen (CSS size × pixel ratio), so
 * high-resolution screens show deeper levels at the same zoom. Smaller
 * holons show as their outline (circle, frame, S2/S3* markers) only.
 */
export const HOLON_LOD_MIN_PX = 10;

/**
 * Numerically safe bounds used instead of `MIN_ZOOM`/`MAX_ZOOM` when
 * `infiniteZoom` is on — effectively unbounded, but kept finite so canvas
 * transforms never degenerate.
 */
export const MAX_INF_ZOOM = 1e9;

/** Lower bound for `infiniteZoom` mode. */
export const MIN_INF_ZOOM = 1e-9;

// ── Annotations ───────────────────────────────────────────────────────────────

/** Font size (diagram px) of annotation text boxes (`VsmAnnotation`). */
export const ANNOTATION_FONT_SIZE = 12;

/** Padding (diagram px) between an annotation box's border and its text. */
export const ANNOTATION_PADDING = 8;

/**
 * Maximum width (diagram px) of an annotation box, padding included: longer
 * lines wrap at word boundaries. Shorter text gets a narrower box.
 */
export const ANNOTATION_MAX_WIDTH = 240;
