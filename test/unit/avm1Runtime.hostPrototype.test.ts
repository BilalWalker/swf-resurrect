// A property an AVM1 movie puts on Object.prototype (shared with JavaScript) stays out of the page's for..in.
import { afterEach, describe, expect, it } from 'vitest';
import { frameUnit } from '../support/avm1RuntimeHarness';
import { sceneOf, sprite, start, type Started } from '../support/avm1RuntimeScene';

let current: Started | null = null;
afterEach(() => {
  current?.done();
  current = null;
  for (const k of ['lifeBar', 'hiddenLater', 'prop']) Reflect.deleteProperty(Object.prototype, k);
  Reflect.deleteProperty(Array.prototype, 'sum');
});

/** Names a JavaScript for..in of a fresh object meets (what PixiJS does with uniform structures). */
function jsForIn(o: object): string[] {
  const out: string[] = [];
  // eslint-disable-next-line guard-for-in
  for (const k in o) out.push(k);
  return out;
}

describe('host prototypes', () => {
  it('Object.prototype.x = v is read by every object and enumerated by AVM1, but not by JavaScript', () => {
    current = start(sceneOf(sprite([[]])), [
      frameUnit('f1', 'root', 1, (self, s, rt) => {
        rt.set(s.Object.prototype, 'lifeBar', self);
        const o = rt.construct(s.Object, []);
        rt.set(o, 'own', 1);
        s.trace(o.lifeBar === self);
        s.trace(rt.keys(o).join(','));
        rt.set(s.Array.prototype, 'sum', 3);
        s.trace(rt.keys([]).join(','));
      }),
    ]);
    expect(current.lines).toEqual(['true', 'lifeBar,own', 'lifeBar,sum']); // an array inherits Object.prototype's too
    expect(jsForIn({ a: 1 })).toEqual(['a']);
    expect(jsForIn([1])).toEqual(['0']);
  });
  it('ASSetPropFlags hides and shows such a property for AVM1, and JavaScript never sees it', () => {
    current = start(sceneOf(sprite([[]])), [
      frameUnit('f1', 'root', 1, (_self, s, rt) => {
        rt.set(s.Object.prototype, 'hiddenLater', 1);
        s.ASSetPropFlags(s.Object.prototype, 'hiddenLater', 1);
        s.trace(rt.keys(rt.construct(s.Object, [])).length);
        s.ASSetPropFlags(s.Object.prototype, 'hiddenLater', 0, 1);
        s.trace(rt.keys(rt.construct(s.Object, [])).join(','));
      }),
    ]);
    expect(current.lines).toEqual(['0', 'hiddenLater']);
    expect(jsForIn({})).toEqual([]);
  });
  it('addProperty on Object.prototype stays out of JavaScript for..in too', () => {
    current = start(sceneOf(sprite([[]])), [
      frameUnit('f1', 'root', 1, (_self, s, rt) => {
        s.Object.prototype.addProperty('prop', () => 5, null);
        s.trace(rt.construct(s.Object, []).prop);
        s.trace(rt.keys(rt.construct(s.Object, [])).join(','));
      }),
    ]);
    expect(current.lines).toEqual(['5', 'prop']);
    expect(jsForIn({})).toEqual([]);
  });
});
