/**
 * AnnotationRenderer
 * Draws host-supplied text boxes (`VsmAnnotation`: instructions, hints,
 * notes) on top of the diagram. The host gives only the text and the box
 * centre in diagram coordinates; font, padding, border and colors come from
 * the library, and each box is sized to fit its text.
 */

import Konva from 'konva';
import type { VsmAnnotation } from '../types';
import { COLORS, type Palette } from '../utils/palette';
import { ANNOTATION_FONT_SIZE, ANNOTATION_PADDING, ANNOTATION_MAX_WIDTH } from '../layout';

const FONT = '-apple-system, system-ui, sans-serif';

/**
 * Render every annotation with non-empty text as a bordered box centred on
 * its `x`/`y`. The box is as wide as the longest line (plus padding), at most
 * `ANNOTATION_MAX_WIDTH` — longer lines wrap at word boundaries — and as tall
 * as the resulting lines. Boxes don't listen to pointer events, so elements
 * underneath stay clickable.
 */
export function renderAnnotationLayer(
  layer: Konva.Layer,
  annotations: readonly VsmAnnotation[],
  colors: Palette = COLORS
): void {
  annotations.forEach((a, i) => {
    if (!a.text?.trim() || !Number.isFinite(a.x) || !Number.isFinite(a.y)) return;

    // Measure at natural width first (Konva sizes auto-width text to its
    // longest line, padding included), then wrap if that is too wide.
    const text = new Konva.Text({
      text: a.text,
      fontSize: ANNOTATION_FONT_SIZE,
      fontFamily: FONT,
      lineHeight: 1.3,
      padding: ANNOTATION_PADDING,
      fill: colors.noteText,
      wrap: 'word',
      listening: false,
    });
    if (text.width() > ANNOTATION_MAX_WIDTH) text.width(ANNOTATION_MAX_WIDTH);
    const w = text.width();
    const h = text.height();

    const box = new Konva.Group({
      name: `annotation-${i}`,
      x: a.x - w / 2,
      y: a.y - h / 2,
      listening: false,
    });
    box.add(
      new Konva.Rect({
        width: w,
        height: h,
        fill: colors.noteFill,
        stroke: colors.noteStroke,
        strokeWidth: 1,
        cornerRadius: 6,
        shadowColor: 'black',
        shadowOpacity: 0.12,
        shadowBlur: 6,
        shadowOffsetY: 1,
        listening: false,
      })
    );
    box.add(text);
    layer.add(box);
  });
}
