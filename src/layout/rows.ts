/**
 * VSM Renderer — Row positions
 */

import { ROW_0, ROW_H } from './constants';

/**
 * Y coordinate of the centre of the S1 unit at zero-based row index `i`.
 *
 * @param i - Zero-based row index (0 = topmost S1 unit).
 */
export function rowY(i: number): number {
  return ROW_0 + i * ROW_H;
}
