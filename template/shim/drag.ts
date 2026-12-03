// Sprite.startDrag and stopDrag: one sprite at a time follows the pointer. The Player calls updateDrag after each
// pointer move it publishes. The same rule as the AVM1 engine's drag: the position is set in the parent's own
// coordinates, so a rotated or scaled parent is followed correctly.
import type { DisplayObject } from './DisplayObject';
import { globalToLocal } from './internal';
import { getPointerPosition } from './pointerState';
import { isStage } from './Stage';

interface DragBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

let dragging: { target: DisplayObject; dx: number; dy: number; bounds: DragBounds | null } | null = null;

/** The pointer in the coordinates of the parent of `d` (stage coordinates when the parent is the Stage or absent). */
function pointerInParent(d: DisplayObject): { x: number; y: number } {
  const ptr = getPointerPosition();
  const p = d._parent;
  return p !== null && !isStage(p) ? globalToLocal(p as DisplayObject, ptr.x, ptr.y) : ptr;
}

/**
 * Starts the drag of `target` and ends any other. With lockCenter the registration point jumps to the pointer at
 * once; without it the offset between the two at this moment is kept. `bounds` is in the parent's coordinates.
 */
export function startDragOf(target: DisplayObject, lockCenter: boolean, bounds: DragBounds | null): void {
  const local = pointerInParent(target);
  const kept = bounds === null ? null : { x: Number(bounds.x), y: Number(bounds.y), width: Number(bounds.width), height: Number(bounds.height) };
  dragging = { target, dx: lockCenter ? 0 : target.x - local.x, dy: lockCenter ? 0 : target.y - local.y, bounds: kept };
  if (lockCenter) updateDrag();
}

/** Ends the drag in progress, whichever sprite it is. */
export function stopDragAll(): void {
  dragging = null;
}

/** The sprite being dragged, or null. */
export function dragTarget(): DisplayObject | null {
  return dragging === null ? null : dragging.target;
}

/** Moves the dragged sprite to the pointer, inside its bounds. Does nothing when no drag is in progress. */
export function updateDrag(): void {
  const g = dragging;
  if (g === null) return;
  const local = pointerInParent(g.target);
  let x = local.x + g.dx;
  let y = local.y + g.dy;
  if (g.bounds !== null) {
    const { x: l, y: t } = g.bounds;
    const r = l + g.bounds.width;
    const b = t + g.bounds.height;
    x = Math.min(Math.max(x, Math.min(l, r)), Math.max(l, r));
    y = Math.min(Math.max(y, Math.min(t, b)), Math.max(t, b));
  }
  g.target.x = x;
  g.target.y = y;
}
