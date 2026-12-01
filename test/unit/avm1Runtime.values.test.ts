// AVM1 conversions and operators (template/avm1/values.ts).
import { describe, expect, it } from 'vitest';
import { Avm1Values, numberToString, stringToNumber } from '../../template/avm1/values';

const v7 = new Avm1Values(15);
const v6 = new Avm1Values(6);

describe('numberToString', () => {
  it('prints 15 significant digits and switches to exponent form outside 1e-5 .. 1e15', () => {
    expect(numberToString(0.1 + 0.2)).toBe('0.3');
    expect(numberToString(1 / 3)).toBe('0.333333333333333');
    expect(numberToString(123456789012345)).toBe('123456789012345');
    expect(numberToString(1e15)).toBe('1e+15');
    expect(numberToString(1e21)).toBe('1e+21');
    expect(numberToString(1.5e-7)).toBe('1.5e-7');
    expect(numberToString(0.00001)).toBe('0.00001');
    expect(numberToString(-2.5)).toBe('-2.5');
  });
  it('prints NaN, infinities and -0', () => {
    expect(numberToString(NaN)).toBe('NaN');
    expect(numberToString(Infinity)).toBe('Infinity');
    expect(numberToString(-Infinity)).toBe('-Infinity');
    expect(numberToString(-0)).toBe('0');
  });
});

describe('stringToNumber', () => {
  it('reads decimals, hexadecimal from SWF 6, and gives NaN for empty or trailing text', () => {
    expect(stringToNumber('12', 15)).toBe(12);
    expect(stringToNumber('  12', 15)).toBe(12);
    expect(stringToNumber('1.5e3', 15)).toBe(1500);
    expect(stringToNumber('0x1A', 15)).toBe(26);
    expect(stringToNumber('-0x10', 15)).toBe(-16);
    expect(stringToNumber('', 15)).toBeNaN();
    expect(stringToNumber('   ', 15)).toBeNaN();
    expect(stringToNumber('12px', 15)).toBeNaN();
  });
});

describe('Avm1Values by SWF version', () => {
  it('toNumber: undefined and null are NaN from SWF 7, 0 before', () => {
    expect(v7.toNumber(undefined)).toBeNaN();
    expect(v6.toNumber(undefined)).toBe(0);
    expect(v7.toNumber(null)).toBeNaN();
    expect(v6.toNumber(null)).toBe(0);
    expect(v7.toNumber(true)).toBe(1);
    expect(v7.toNumber({ valueOf: () => 950 })).toBe(950);
  });
  it('toString: undefined is "undefined" from SWF 7 and empty before; arrays join AVM1 strings', () => {
    expect(v7.toString(undefined)).toBe('undefined');
    expect(v6.toString(undefined)).toBe('');
    expect(v7.toString([1, undefined, 'a'])).toBe('1,undefined,a');
    expect(v7.toString(null)).toBe('null');
    expect(v7.toString({})).toBe('[object Object]');
    expect(v7.toString(() => 1)).toBe('[type Function]');
    expect(v7.toString({ toString: () => 'x' })).toBe('x');
  });
  it('toBoolean: a string is true when non-empty from SWF 7, by its number before', () => {
    expect(v7.toBoolean('false')).toBe(true);
    expect(v7.toBoolean('')).toBe(false);
    expect(v6.toBoolean('0')).toBe(false);
    expect(v6.toBoolean('abc')).toBe(false);
    expect(v6.toBoolean('2')).toBe(true);
    expect(v7.toBoolean(NaN)).toBe(false);
    expect(v7.toBoolean({})).toBe(true);
  });
  it('typeOf', () => {
    expect(v7.typeOf(null)).toBe('null');
    expect(v7.typeOf(undefined)).toBe('undefined');
    expect(v7.typeOf(() => 1)).toBe('function');
    expect(v7.typeOf([])).toBe('object');
    expect(v7.typeOf('a')).toBe('string');
  });
  it('add: a string side concatenates through AVM1 toString, otherwise numbers add', () => {
    expect(v7.add('a', 1)).toBe('a1');
    expect(v7.add(1, 2)).toBe(3);
    expect(v7.add(0.1 + 0.2, 'x')).toBe('0.3x');
    expect(v7.add(undefined, 1)).toBeNaN();
    expect(v6.add(undefined, 1)).toBe(1);
    expect(v7.add('a', undefined)).toBe('aundefined');
    expect(v6.add('a', undefined)).toBe('a');
  });
  it('eq', () => {
    expect(v7.eq(null, undefined)).toBe(true);
    expect(v7.eq('1', 1)).toBe(true);
    expect(v7.eq(true, 1)).toBe(true);
    expect(v7.eq({}, {})).toBe(false);
    expect(v7.eq({ valueOf: () => 5 }, 5)).toBe(true);
    // Two NaN numbers are equal in AVM1 (equals2_swf6, equals2_swf7: "NaN == NaN" is true).
    expect(v7.eq(NaN, NaN)).toBe(true);
    expect(v7.eq(undefined, 0)).toBe(false);
  });
  it('lt: strings compare by code unit, NaN gives undefined', () => {
    expect(v7.lt(1, NaN)).toBeUndefined();
    expect(v7.lt('a', 'b')).toBe(true);
    expect(v7.lt('10', '9')).toBe(true);
    expect(v7.lt(10, '9')).toBe(false);
    expect(v7.lt(undefined, 1)).toBeUndefined();
  });
});

describe('SWF 4 operators', () => {
  const v4 = new Avm1Values(4);
  it('reads the leading decimal number of a string, and 0 when there is none (add_swf4, equals_swf4_alt)', () => {
    expect(v4.toNumber('150a')).toBe(150);
    expect(v4.toNumber('0x96')).toBe(0);
    expect(v4.toNumber('ab')).toBe(0);
    expect(v4.toNumber('  -2.5e1x')).toBe(-25);
  });
  it('+ adds as numbers, == and < compare as numbers (add_swf4, equals_swf4_alt, lessthan_swf4_alt)', () => {
    expect(v4.add('ab', 'cd')).toBe(0);
    expect(v4.add('300', '150a')).toBe(450);
    expect(v4.eq('100', '100ABC')).toBe(true);
    expect(v4.eq(undefined, 0)).toBe(true);
    expect(v4.eq(NaN, NaN)).toBe(false);
    expect(v4.lt('0x10', '16')).toBe(true);
    expect(v4.lt(NaN, 1)).toBe(false);
  });
  it('== reads the right side first (equals_swf4_alt: OBJ_2 before OBJ_1)', () => {
    const order: string[] = [];
    const o = (name: string, n: number): object => ({ valueOf: () => (order.push(name), n) });
    expect(v4.eq(o('a', 1), o('b', 1))).toBe(true);
    expect(order).toEqual(['b', 'a']);
  });
  it('prints booleans as 1 and 0 (swf4_actions_bool)', () => {
    expect(v4.toString(true)).toBe('1');
    expect(v4.toString(false)).toBe('0');
    expect(v7.toString(true)).toBe('true');
  });
});

describe('strings with trailing whitespace (is_finite)', () => {
  it('a number followed by whitespace is NaN; leading whitespace is skipped', () => {
    expect(stringToNumber('  5  ', 8)).toBeNaN();
    expect(stringToNumber('  5', 8)).toBe(5);
  });
});

describe('objects with no toString (issue_768, object_function, global_is_bare)', () => {
  it('print as [type Object] and equal null and undefined', () => {
    const bare = Object.create(null) as object;
    expect(v7.toString(bare)).toBe('[type Object]');
    expect(v7.eq(bare, null)).toBe(true);
    expect(v7.eq(undefined, bare)).toBe(true);
    expect(v7.eq({}, null)).toBe(false);
    expect(v7.toString({})).toBe('[object Object]');
  });
});

describe('arrays as strings (global_array, array_prototyping)', () => {
  it('print every index up to length, a hole as undefined, never read from the prototype', () => {
    expect(v7.toString(new Array(3))).toBe('undefined,undefined,undefined');
    expect(v7.toString(Object.assign(new Array(2), { 1: 'x' }))).toBe('undefined,x');
    const holed = new Array(1);
    Object.setPrototypeOf(holed, Object.assign(Object.create(Array.prototype) as object, { 0: 'a' }));
    expect(v7.toString(holed)).toBe('undefined');
  });
});

describe('hexadecimal and octal strings from SWF 6 (swf6_global_funcs, swf7_global_funcs)', () => {
  it('keep the low 32 bits as a signed integer, then the sign; octal only with nothing before the 0', () => {
    expect(stringToNumber('0x1999999981ffffff', 7)).toBe(-2113929217);
    expect(stringToNumber('0x10', 7)).toBe(16);
    expect(stringToNumber('037777777777', 7)).toBe(-1);
    expect(stringToNumber('-037777777777', 7)).toBe(1);
    expect(stringToNumber('+010', 7)).toBe(8);
    expect(stringToNumber('-010', 6)).toBe(-8);
    expect(stringToNumber(' 010', 7)).toBe(10);
    expect(stringToNumber('010', 5)).toBe(10);
    expect(stringToNumber('0x10', 5)).toBeNaN();
  });
});

describe('NaN in == (equals2_swf6, equals2_swf7)', () => {
  it('two NaN numbers are equal; a string that reads as NaN is not', () => {
    expect(v7.eq(NaN, NaN)).toBe(true);
    expect(v7.eq({ valueOf: () => NaN }, NaN)).toBe(true);
    expect(v7.eq('NaN', NaN)).toBe(false);
    expect(v7.eq(NaN, 1)).toBe(false);
  });
});
