// ASSetPropFlags attributes (template/avm1/propFlags.ts), from Ruffle's as_set_prop_flags tests.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { hiddenByVersion, isDontDelete, setPropFlags } from '../../template/avm1/propFlags';

describe('ASSetPropFlags', () => {
  it('sets (old & ~clear) | set: dont-enumerate, dont-delete, read-only (as_set_prop_flags)', () => {
    const o: Record<string, unknown> = { a: 3 };
    setPropFlags(o, ['a'], 1, 1, 8);
    expect(Object.prototype.propertyIsEnumerable.call(o, 'a')).toBe(false);
    setPropFlags(o, ['a'], 6, 1, 8);
    expect(Object.prototype.propertyIsEnumerable.call(o, 'a')).toBe(true);
    expect(isDontDelete(o, 'a')).toBe(true);
    expect(Reflect.set(o, 'a', 9)).toBe(false);
    expect(o['a']).toBe(3);
    setPropFlags(o, null, 0, 7, 8);
    expect(isDontDelete(o, 'a')).toBe(false);
    o['a'] = 9;
    expect(o['a']).toBe(9);
  });
  it('hides a property in the SWF versions its version flag leaves out, and puts it back (as_set_prop_flags_version_swf5..9)', () => {
    const masks: Record<number, number> = { 5: 0x7480, 6: 0x7500, 7: 0x7000, 8: 0x6000, 9: 0x4000 };
    for (const [version, mask] of Object.entries(masks)) {
      for (let bits = 0; bits < 0x10000; bits += 8) expect(hiddenByVersion(bits, Number(version))).toBe((bits & mask) !== 0);
    }
    const o: Record<string, unknown> = { p: 1 };
    setPropFlags(o, ['p'], 4096, 0, 7);
    expect('p' in o).toBe(false);
    setPropFlags(o, ['p'], 0, 4096, 7);
    expect(o['p']).toBe(1);
  });
  it('setting then clearing every flag leaves an ordinary property', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 0xffff }), fc.integer({ min: 5, max: 10 }), (flags, version) => {
        const o: Record<string, unknown> = { p: 1 };
        setPropFlags(o, ['p'], flags, 0, version);
        setPropFlags(o, ['p'], 0, 0xffff, version);
        const d = Object.getOwnPropertyDescriptor(o, 'p');
        return d !== undefined && d.value === 1 && d.enumerable === true && d.writable === true && !isDontDelete(o, 'p');
      }),
    );
  });
});
