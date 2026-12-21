/**
 * Hover tooltips
 *
 * Layer renderers mark a hoverable node with its tooltip content (a Konva
 * attribute, see {@link tooltipAttrs}): S1 units, the metasystem elements
 * and the environments, each with its name and description. The renderer shows one shared
 * tooltip for whichever marked node is under the pointer ({@link findTooltip}
 * walks up from the hit shape, so the innermost marked node wins — e.g. a
 * unit or bar inside a filled holon over the holon around it), next to the
 * node's outline ({@link tooltipAnchorRect}). Renderers stay free of DOM and
 * pointer handling, and nested holon windows need no extra plumbing.
 */

import type Konva from 'konva';

/** What a tooltip shows: a bold title line and an optional body. */
export interface TooltipContent {
  title: string;
  body?: string;
}

/** Konva attribute that carries a node's tooltip content. */
export const TOOLTIP_ATTR = 'vsmTooltip';

/** Node config entries that mark a node with `content` (none when undefined). */
export function tooltipAttrs(content: TooltipContent | undefined): Record<string, TooltipContent> {
  return content ? { [TOOLTIP_ATTR]: content } : {};
}

/** Anything with an optional name and description (S1 units, metasystem nodes, environments). */
export interface Described {
  name?: string;
  description?: string;
}

/**
 * Tooltip of an element that may have no name or description — metasystem
 * functions, the future environment: its name (or `fallbackTitle`, e.g.
 * "System 5", when only a description is given) over its description.
 * `undefined` when there is neither — the element then has no tooltip.
 */
export function describedTooltip(
  node: Described,
  fallbackTitle: string
): TooltipContent | undefined {
  const title = node.name?.trim();
  const body = node.description?.trim();
  if (!title && !body) return undefined;
  return { title: title || fallbackTitle, ...(body ? { body } : {}) };
}

/**
 * Tooltip of an element that always shows a label — S1 units, environment
 * blobs: its name (or `label` — "1a", the blob id — when unnamed, as drawn
 * on the diagram) over its description, if any. Every such element has one.
 */
export function labelledTooltip(node: Described, label: string): TooltipContent {
  const body = node.description?.trim();
  return { title: node.name?.trim() || label, ...(body ? { body } : {}) };
}

/** Role titles of the metasystem elements, used when a node has no name. */
export const META_TITLES = {
  s5: 'System 5',
  s4: 'System 4',
  s3: 'System 3',
  s3star: 'System 3*',
  s2: 'System 2',
} as const;

type TooltipNode = Pick<Konva.Node, 'getAttr' | 'getParent'>;

/**
 * The nearest node, from `target` up through its ancestors, that carries a
 * tooltip, with its content; `null` when none does.
 */
export function findTooltip<N extends TooltipNode>(
  target: N | null | undefined
): { node: N; content: TooltipContent } | null {
  for (let n: TooltipNode | null | undefined = target; n; n = n.getParent?.()) {
    const content = n.getAttr?.(TOOLTIP_ATTR) as TooltipContent | undefined;
    if (content) return { node: n as N, content };
  }
  return null;
}

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

type AnchorNode = Pick<Konva.Node, 'getClientRect'> & {
  getChildren?: () => ArrayLike<AnchorNode>;
};

/**
 * On-screen bounds to place a tooltip next to: a shape's own bounds; for a
 * group, the union of its direct child shapes — the element's outline
 * (circle, box, markers, labels). Nested groups are left out: they are the
 * clipped windows of a filled holon, and Konva measures a group without its
 * clip, so the hidden parts of the child diagram would stretch the bounds.
 */
export function tooltipAnchorRect(node: AnchorNode): Rect {
  const children = node.getChildren?.();
  const shapes = children ? Array.from(children).filter((c) => !c.getChildren) : [];
  if (shapes.length === 0) return node.getClientRect();
  const rects = shapes.map((c) => c.getClientRect());
  const x0 = Math.min(...rects.map((r) => r.x));
  const y0 = Math.min(...rects.map((r) => r.y));
  const x1 = Math.max(...rects.map((r) => r.x + r.width));
  const y1 = Math.max(...rects.map((r) => r.y + r.height));
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}
