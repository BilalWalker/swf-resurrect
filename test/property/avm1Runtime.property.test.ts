// Rules of the AVM1 runtime that hold for all inputs (fast-check).
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { ActionQueue, type ActionPriority } from '../../template/avm1/actionQueue';
import { Avm1Values, numberToString, stringToNumber } from '../../template/avm1/values';

const v = new Avm1Values(15);

describe('AVM1 values (properties)', () => {
  it('an integer below 1e15 prints as JavaScript prints it', () => {
    fc.assert(fc.property(fc.integer({ min: -(1e15 - 1), max: 1e15 - 1 }), (n) => numberToString(n) === String(Object.is(n, -0) ? 0 : n)));
  });
  // Below 1e300: rounding the largest doubles to 15 digits reads back as Infinity.
  it('a finite number read back from its string is within 15 significant digits', () => {
    fc.assert(
      fc.property(fc.double({ noNaN: true, min: -1e300, max: 1e300 }), (n) => {
        const back = stringToNumber(numberToString(n), 15);
        if (n === 0) return back === 0;
        return Math.abs(back - n) <= Math.abs(n) * 1e-14;
      }),
    );
  });
  it('adding two numbers is JavaScript addition; a string side always gives a string', () => {
    fc.assert(fc.property(fc.double(), fc.double(), (a, b) => Object.is(v.add(a, b), a + b)));
    fc.assert(fc.property(fc.string(), fc.anything(), (a, b) => typeof v.add(a, b) === 'string' && typeof v.add(b, a) === 'string'));
  });
  it('eq is symmetric on primitives', () => {
    const prim = fc.oneof(fc.double(), fc.string(), fc.boolean(), fc.constant(undefined), fc.constant(null), fc.integer().map(String));
    fc.assert(fc.property(prim, prim, (a, b) => v.eq(a, b) === v.eq(b, a)));
  });
  it('lt of two numbers is JavaScript < unless one is NaN, then undefined', () => {
    fc.assert(
      fc.property(fc.double(), fc.double(), (a, b) => {
        const r = v.lt(a, b);
        return Number.isNaN(a) || Number.isNaN(b) ? r === undefined : r === a < b;
      }),
    );
  });
});

describe('ActionQueue (properties)', () => {
  it('runs everything queued before a drain by priority, first in first out inside a priority', () => {
    fc.assert(
      fc.property(fc.array(fc.constantFrom<ActionPriority>(0, 1, 2), { maxLength: 40 }), (prios) => {
        const q = new ActionQueue();
        const ran: number[] = [];
        prios.forEach((p, i) => q.push(p, { owner: null, runWhenRemoved: false, run: () => ran.push(i) }));
        q.drain();
        const want = prios.map((p, i) => ({ p, i })).sort((a, b) => b.p - a.p || a.i - b.i).map((x) => x.i);
        expect(ran).toEqual(want);
      }),
    );
  });
  it('drops the actions of a removed owner unless they run when removed', () => {
    fc.assert(
      fc.property(fc.array(fc.tuple(fc.boolean(), fc.boolean()), { maxLength: 30 }), (spec) => {
        const q = new ActionQueue();
        const ran: number[] = [];
        spec.forEach(([removed, unload], i) => q.push(0, { owner: { removed }, runWhenRemoved: unload, run: () => ran.push(i) }));
        q.drain();
        expect(ran).toEqual(spec.map((s, i) => ({ s, i })).filter(({ s }) => !s[0] || s[1]).map(({ i }) => i));
      }),
    );
  });
});
