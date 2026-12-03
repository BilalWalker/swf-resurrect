import { registerClassName } from './internal';
import { Point } from './Point';

/**
 * flash.geom.Rectangle with the members of as3-coverage Requirement 23.5. Setting `x` or `y` keeps `width` and
 * `height`; setting `left` or `top` moves that edge and changes the size so that `right` and `bottom` stay.
 * Edge rules (touching rectangles do not intersect, an empty operand gives the zero rectangle) follow
 * Requirement 23.6; the Flash behaviour for rectangles that only touch was neither read nor measured.
 *
 * The other members follow the AS3 documentation (real-games Task 78): `topLeft`, `bottomRight` and `size` give a new
 * Point each time; setting `topLeft` moves the corner and keeps the opposite one, as `left` and `top` do; `contains`
 * takes the left and top edges and leaves out the right and bottom ones; a rectangle is empty when its width or
 * height is 0 or less; `union` with an empty rectangle gives a copy of the other. Not read in Ruffle, not measured.
 */
export class Rectangle {
  x: number;
  y: number;
  width: number;
  height: number;

  constructor(x = 0, y = 0, width = 0, height = 0) {
    this.x = x;
    this.y = y;
    this.width = width;
    this.height = height;
  }

  get left(): number {
    return this.x;
  }
  set left(v: number) {
    this.width += this.x - v;
    this.x = v;
  }
  get top(): number {
    return this.y;
  }
  set top(v: number) {
    this.height += this.y - v;
    this.y = v;
  }
  get right(): number {
    return this.x + this.width;
  }
  set right(v: number) {
    this.width = v - this.x;
  }
  get bottom(): number {
    return this.y + this.height;
  }
  set bottom(v: number) {
    this.height = v - this.y;
  }

  /** The overlap of the two rectangles, or the rectangle (0, 0, 0, 0) when they do not overlap. */
  intersection(rect: Rectangle): Rectangle {
    const l = Math.max(this.left, rect.left);
    const t = Math.max(this.top, rect.top);
    const r = Math.min(this.right, rect.right);
    const b = Math.min(this.bottom, rect.bottom);
    if (!(r > l) || !(b > t)) return new Rectangle(0, 0, 0, 0);
    return new Rectangle(l, t, r - l, b - t);
  }

  intersects(rect: Rectangle): boolean {
    const i = this.intersection(rect);
    return i.width > 0 && i.height > 0;
  }

  offset(dx: number, dy: number): void {
    this.x += dx;
    this.y += dy;
  }

  offsetPoint(point: Point): void {
    this.x += point.x;
    this.y += point.y;
  }

  /** The top-left corner as a new Point. Setting it moves the corner; the bottom-right corner stays. */
  get topLeft(): Point {
    return new Point(this.x, this.y);
  }
  set topLeft(v: Point) {
    this.left = v.x;
    this.top = v.y;
  }

  /** The bottom-right corner as a new Point. Setting it changes the size; the top-left corner stays. */
  get bottomRight(): Point {
    return new Point(this.right, this.bottom);
  }
  set bottomRight(v: Point) {
    this.right = v.x;
    this.bottom = v.y;
  }

  /** Width and height as a new Point. */
  get size(): Point {
    return new Point(this.width, this.height);
  }
  set size(v: Point) {
    this.width = v.x;
    this.height = v.y;
  }

  /** True for a point inside: the left and top edges count, the right and bottom edges do not. */
  contains(x: number, y: number): boolean {
    return x >= this.x && x < this.right && y >= this.y && y < this.bottom;
  }

  containsPoint(point: Point): boolean {
    return this.contains(point.x, point.y);
  }

  /** True when `rect` lies wholly inside this one; its right and bottom edges may lie on this one's. */
  containsRect(rect: Rectangle): boolean {
    const r = rect.right;
    const b = rect.bottom;
    return rect.x >= this.x && rect.x < this.right && rect.y >= this.y && rect.y < this.bottom && r > this.x && r <= this.right && b > this.y && b <= this.bottom;
  }

  /** True when the width or the height is 0 or less. */
  isEmpty(): boolean {
    return this.width <= 0 || this.height <= 0;
  }

  setEmpty(): void {
    this.x = 0;
    this.y = 0;
    this.width = 0;
    this.height = 0;
  }

  setTo(x: number, y: number, width: number, height: number): void {
    this.x = x;
    this.y = y;
    this.width = width;
    this.height = height;
  }

  copyFrom(rect: Rectangle): void {
    this.setTo(rect.x, rect.y, rect.width, rect.height);
  }

  clone(): Rectangle {
    return new Rectangle(this.x, this.y, this.width, this.height);
  }

  equals(rect: Rectangle): boolean {
    return this.x === rect.x && this.y === rect.y && this.width === rect.width && this.height === rect.height;
  }

  /** The smallest rectangle that holds both. An empty operand does not count: the result is a copy of the other. */
  union(rect: Rectangle): Rectangle {
    if (this.isEmpty()) return rect.clone();
    if (rect.isEmpty()) return this.clone();
    const l = Math.min(this.x, rect.x);
    const t = Math.min(this.y, rect.y);
    return new Rectangle(l, t, Math.max(this.right, rect.right) - l, Math.max(this.bottom, rect.bottom) - t);
  }

  /** Grows by `dx` on the left and on the right, and by `dy` on the top and on the bottom. */
  inflate(dx: number, dy: number): void {
    this.x -= dx;
    this.width += 2 * dx;
    this.y -= dy;
    this.height += 2 * dy;
  }

  inflatePoint(point: Point): void {
    this.inflate(point.x, point.y);
  }

  toString(): string {
    return `(x=${this.x}, y=${this.y}, w=${this.width}, h=${this.height})`;
  }
}

registerClassName(Rectangle, 'Rectangle');
