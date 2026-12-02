// Regression: the nesting test of groupContours used only the on-curve points of each subpath. A round outline drawn
// with a few curves whose end points sit on the diagonals (a letter "o") is then a much smaller polygon than the
// outline itself; its counter, with end points on the axes, reaches outside that polygon, was taken for an outer
// contour and was filled. In a real file (impossible-quiz-deluxe 1866, a handwritten note) the counters of the letters
// came out filled.
import { describe, expect, it } from 'vitest';
import { groupContours } from '../../src/convert/evenOdd';
import type { PathCmd } from '../../template/runtime/shapeJson';

const d = 10 / Math.SQRT2;
/** Outline of radius about 10: end points on the diagonals, control points on the axes. */
const ring: PathCmd[] = [
  ['M', d, -d],
  ['Q', 2 * d, 0, d, d],
  ['Q', 0, 2 * d, -d, d],
  ['Q', -2 * d, 0, -d, -d],
  ['Q', 0, -2 * d, d, -d],
];
/** Counter of radius 8: end points on the axes, so (8, 0) lies outside the diagonal end points of the outline. */
const counter: PathCmd[] = [
  ['M', 8, 0],
  ['Q', 8, 8, 0, 8],
  ['Q', -8, 8, -8, 0],
  ['Q', -8, -8, 0, -8],
  ['Q', 8, -8, 8, 0],
];

describe('groupContours with curved outlines', () => {
  it('the counter of a round letter is a hole of its outline', () => {
    const c = groupContours([ring, counter]);
    expect(c).toHaveLength(1);
    expect(c[0].outer).toEqual(ring);
    expect(c[0].holes).toEqual([counter]);
  });

  it('a hole with no outer around it is kept as an outer, not dropped', () => {
    const sq = (x: number, y: number): PathCmd[] => [['M', x, y], ['L', x + 10, y], ['L', x + 10, y + 10], ['L', x, y + 10], ['L', x, y]];
    const c = groupContours([sq(0, 0), sq(5, 5)]);
    expect(c.reduce((n, k) => n + 1 + k.holes.length, 0)).toBe(2);
  });
});
