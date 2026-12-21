/**
 * VSM Renderer - Main Entry Point
 *
 * Export all public types and the VsmRenderer class
 */

// Re-export types
export type {
  VsmSystem,
  S1Unit,
  S1Operation,
  S1Management,
  Metasystem,
  MetasystemNode,
  VsmAnnotation,
  EnvBlob,
  FutureEnvironment,
  ChannelId,
  ChannelVisibility,
  VsmEvent,
  VsmRendererOptions,
  HolonPath,
  HolonPathStep,
} from './types';

// Export the main renderer
export { VsmRenderer } from './VsmRenderer';

// Export layout constants and helpers
export {
  CANVAS_WIDTH,
  CANVAS_HEIGHT,
  S5,
  S4,
  S3,
  S3STAR,
  S2,
  CIRCLE_X,
  CIRCLE_R,
  SQ_CX,
  SQ_W,
  SQ_H,
  ENV_X,
  ROW_0,
  ROW_H,
  CMD_L,
  CMD_R,
  AUDIT_X,
  LADDER_L,
  LADDER_R,
  SPINE_X,
  MAX_ZOOM,
  MIN_ZOOM,
  MAX_INF_ZOOM,
  MIN_INF_ZOOM,
  DEFAULT_RECURSION_DEPTH,
  MINI_FRAME_PAD,
  MINI_FRAME_PAD_X,
  HOLON_ROTATION,
  HOLON_OPS_R,
  HOLON_META_SCALE,
  HOLON_GAP,
  HOLON_OPS_INSET,
  HOLON_TRIANGLE_W,
  HOLON_TRIANGLE_H,
  HOLON_TRIANGLE_AXIAL,
  HOLON_TRIANGLE_SIDE,
  HOLON_LOD_MIN_PX,
  ANNOTATION_FONT_SIZE,
  ANNOTATION_PADDING,
  ANNOTATION_MAX_WIDTH,
  rowY,
  canvasHeight,
} from './layout';

// Export colors
export { COLORS, getColors } from './utils/palette';
export type { Palette, RendererTheme } from './utils/palette';

// Export geometry utilities
export { blob, blobPoints, envSilhouette, wave, SHAPE_DEF, shapeD } from './utils/geometry';
