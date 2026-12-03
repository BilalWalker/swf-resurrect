import type { ShapeBounds } from './backend';

/** Minimal structural view of a display object for hit testing. */
export interface HitNode {
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  /** Degrees. */
  rotation: number;
  visible: boolean;
  /** Ascending depth order; the last child is topmost. */
  readonly children?: readonly HitNode[];
  /** Present on shapes only, in shape-origin coordinates. */
  readonly bounds?: ShapeBounds;
  /** Filled areas of code-drawn graphics, in local coordinates (circles and polygons). Hit like bounds. */
  readonly areas?: readonly HitArea[];
  /**
   * The outline of a timeline shape, in the coordinates of `bounds`. When present, a point inside `bounds` hits only
   * where the shape has paint: inside a fill (and in none of its holes) or on a stroke. Absent: the whole of `bounds`.
   */
  readonly outline?: ShapeOutline;
}

type HitRing = readonly (readonly [number, number])[];
/** One path of a shape, flattened to straight rings. `half` is half the stroke width, 0 for no stroke. */
export interface OutlinePath {
  readonly filled: boolean;
  readonly contours: readonly { readonly outer: readonly HitRing[]; readonly holes: readonly HitRing[] }[];
  readonly half: number;
}
export type ShapeOutline = readonly OutlinePath[];

function inRing(pts: HitRing, px: number, py: number): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i]!;
    const [xj, yj] = pts[j]!;
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function nearRing(pts: HitRing, px: number, py: number, d: number): boolean {
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1]!;
    const [bx, by] = pts[i]!;
    const vx = bx - ax;
    const vy = by - ay;
    const len = vx * vx + vy * vy;
    const t = len === 0 ? 0 : Math.min(1, Math.max(0, ((px - ax) * vx + (py - ay) * vy) / len));
    const qx = ax + t * vx - px;
    const qy = ay + t * vy - py;
    if (qx * qx + qy * qy <= d * d) return true;
  }
  return false;
}

/**
 * True where the shape has paint. A fill is even-odd inside the outer rings of a contour and in none of its holes
 * (the rule of overlap.ts); a stroke is hit within half its width of a segment.
 */
export function inOutline(outline: ShapeOutline, px: number, py: number): boolean {
  for (const p of outline) {
    for (const c of p.contours) {
      if (p.filled) {
        let inside = false;
        for (const ring of c.outer) if (inRing(ring, px, py)) inside = !inside;
        if (inside && !c.holes.some((h) => inRing(h, px, py))) return true;
      }
      if (p.half > 0 && (c.outer.some((r) => nearRing(r, px, py, p.half)) || c.holes.some((r) => nearRing(r, px, py, p.half)))) return true;
    }
  }
  return false;
}

export type HitArea = { kind: 'circle'; x: number; y: number; r: number } | { kind: 'polygon'; points: readonly (readonly [number, number])[] };

function inArea(a: HitArea, px: number, py: number): boolean {
  if (a.kind === 'circle') return (px - a.x) ** 2 + (py - a.y) ** 2 <= a.r * a.r;
  return inRing(a.points, px, py);
}

function inBody(node: HitNode, lx: number, ly: number): boolean {
  const b = node.bounds;
  if (b && lx >= b.x && lx <= b.x + b.width && ly >= b.y && ly <= b.y + b.height && (node.outline === undefined || inOutline(node.outline, lx, ly))) return true;
  return node.areas !== undefined && node.areas.some((a) => inArea(a, lx, ly));
}

/**
 * Returns the topmost visible shape whose bounds contain the point
 * (x, y), given in the root's parent space. Containers have no area.
 */
export function hitTest<T extends HitNode>(root: T, x: number, y: number): T | null {
  return hit(root, x, y) as T | null;
}

function hit(node: HitNode, px: number, py: number): HitNode | null {
  if (!node.visible) return null;

  const rad = (node.rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  // Forward: p' = T + R * S * local. Inverse: local = S^-1 * R^-1 * (p - T).
  if (node.scaleX === 0 || node.scaleY === 0) return null;
  const dx = px - node.x;
  const dy = py - node.y;
  const lx = (cos * dx + sin * dy) / node.scaleX;
  const ly = (-sin * dx + cos * dy) / node.scaleY;

  const children = node.children;
  if (children) {
    for (let i = children.length - 1; i >= 0; i--) {
      const found = hit(children[i]!, lx, ly);
      if (found) return found;
    }
  }

  return inBody(node, lx, ly) ? node : null;
}

/**
 * Every visible shape whose bounds contain the point (x, y), topmost first (the order in which `hitTest`
 * would meet them). Same coordinate rules as `hitTest`.
 */
export function hitTestAll<T extends HitNode>(root: T, x: number, y: number): T[] {
  const out: HitNode[] = [];
  collect(root, x, y, out);
  return out as T[];
}

function collect(node: HitNode, px: number, py: number, out: HitNode[]): void {
  if (!node.visible) return;
  if (node.scaleX === 0 || node.scaleY === 0) return;
  const rad = (node.rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = px - node.x;
  const dy = py - node.y;
  const lx = (cos * dx + sin * dy) / node.scaleX;
  const ly = (-sin * dx + cos * dy) / node.scaleY;
  const children = node.children;
  if (children) {
    for (let i = children.length - 1; i >= 0; i--) collect(children[i]!, lx, ly, out);
  }
  if (inBody(node, lx, ly)) out.push(node);
}

/** Minimal view of a display object for the Hit_Target rule. `parent` is the Stage_Object (or null) for the root. */
export interface TargetNode<S = unknown> {
  readonly parent: TargetNode<S> | S | null;
  /** A Sprite or MovieClip (interactive in Ruffle's sense); a Shape is not. */
  readonly isContainer: boolean;
  /** Read only on containers. */
  readonly mouseEnabled: boolean;
  readonly mouseChildren: boolean;
  /** An interactive object with no children, such as a TextField: it is its own Hit_Target (Ruffle: it is interactive). */
  readonly interactiveLeaf?: boolean;
}

type Pick<N> = { kind: 'hit'; target: N } | { kind: 'propagate' };

/**
 * The Hit_Target, following Ruffle's `mouse_pick_avm2` (core/src/display_object/movie_clip.rs) and
 * `Avm2MousePick::combine_with_parent` (core/src/display_object/interactive.rs) at the pinned commit.
 * `hits` are the shapes under the point, topmost first (`hitTestAll`). Per container the children that hold a
 * hit are tried interactive ones (containers) first, then non-interactive ones (shapes), each group in z-order;
 * a shape hit picks its container when that has `mouseEnabled`, else it propagates; a result is combined with
 * each container on the way up (`mouseChildren` false absorbs a hit; a propagate is absorbed by the first
 * enabled container). The root clip is never a target (Ruffle's loader root), so a result of the root, a
 * propagation out of the root and no hit at all give the Stage_Object. With Stage children (Requirement 7.6) the
 * caller resolves one top at a time and passes the root clip as `rootClip`: only that clip is excluded, so a Stage child
 * can be the target.
 */
export function resolveHitTarget<N extends TargetNode<S>, S>(hits: readonly N[], stage: S, rootClip?: N | null): N | S {
  // Children of each container that hold a hit, in first-appearance (= z) order.
  const kids = new Map<N, N[]>();
  let top: N | null = null;
  for (const h of hits) {
    let c: N = h;
    let p = c.parent;
    if (p === null || p === stage) continue; // a shape directly on the stage has no container
    while (p !== null && p !== stage) {
      const container = p as N;
      let list = kids.get(container);
      if (!list) kids.set(container, (list = []));
      if (!list.includes(c)) list.push(c);
      c = container;
      p = c.parent;
    }
    top ??= c;
  }
  if (top === null) return stage;
  const root = top;

  const combine = (res: Pick<N>, k: N): Pick<N> => {
    if (res.kind === 'hit' && k.mouseChildren && res.target !== root) return res;
    return k.mouseEnabled ? { kind: 'hit', target: k } : { kind: 'propagate' };
  };
  const pick = (k: N): Pick<N> => {
    const list = kids.get(k) ?? [];
    let propagated = false;
    const interactive = (n: N): boolean => n.isContainer || n.interactiveLeaf === true;
    for (const c of [...list.filter(interactive), ...list.filter((n) => !interactive(n))]) {
      const res: Pick<N> = c.isContainer
        ? pick(c)
        : c.interactiveLeaf === true
          ? c.mouseEnabled
            ? { kind: 'hit', target: c }
            : { kind: 'propagate' }
          : k.mouseEnabled
            ? { kind: 'hit', target: k }
            : { kind: 'propagate' };
      if (res.kind === 'hit') return combine(res, k);
      propagated = true;
    }
    // A propagated result has lower priority than any hit of a sibling, so it is combined only after the loop.
    return propagated ? combine({ kind: 'propagate' }, k) : { kind: 'propagate' };
  };
  const result = pick(root);
  // rootClip omitted: the topmost ancestor is the root clip (one tree under the Stage). null: no clip is excluded.
  const excluded = rootClip === undefined ? root : rootClip;
  return result.kind === 'hit' && result.target !== excluded ? result.target : stage;
}
