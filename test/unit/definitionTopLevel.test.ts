// getDefinitionByName finds the top-level classes of ActionScript by name, as Flash does. A converted game makes
// the copy of an Array with `new (getDefinitionByName(getQualifiedClassName(value)) as Class)()`; the name of an
// Array is "Array", and the lookup threw Error #1065 because only registered classes were found.
import { describe, expect, it } from 'vitest';
import { getDefinitionByName, getQualifiedClassName, hasDefinitionNamed, registerDefinitions } from '../../template/shim/utils';

describe('getDefinitionByName of a top-level class', () => {
  it('gives the class for Array, Object, String, Number, Boolean, Date, RegExp, Error and Function', () => {
    expect(getDefinitionByName('Array')).toBe(Array);
    expect(getDefinitionByName('Object')).toBe(Object);
    expect(getDefinitionByName('String')).toBe(String);
    expect(getDefinitionByName('Number')).toBe(Number);
    expect(getDefinitionByName('Boolean')).toBe(Boolean);
    expect(getDefinitionByName('Date')).toBe(Date);
    expect(getDefinitionByName('RegExp')).toBe(RegExp);
    expect(getDefinitionByName('Error')).toBe(Error);
    expect(getDefinitionByName('Function')).toBe(Function);
    expect(getDefinitionByName('Math')).toBe(Math);
  });

  it('makes an empty copy of an Array or of an Object through the name of the value', () => {
    const list = new (getDefinitionByName(getQualifiedClassName([1, 2])))();
    expect(Array.isArray(list)).toBe(true);
    expect(list).toEqual([]);
    expect(new (getDefinitionByName(getQualifiedClassName({ a: 1 })))()).toEqual({});
  });

  it('says a top-level class is defined', () => {
    expect(hasDefinitionNamed('Array')).toBe(true);
    expect(hasDefinitionNamed('NoSuchClass')).toBe(false);
  });

  it('still throws Error #1065 for a name that is no class', () => {
    expect(() => getDefinitionByName('NoSuchClass')).toThrow('Error #1065: Variable NoSuchClass is not defined.');
    expect(() => getDefinitionByName('game::Missing')).toThrow('Error #1065');
  });

  it('gives a registered class before a top-level one of the same name', () => {
    class Stamp {}
    registerDefinitions({ 'game.Stamp': Stamp });
    expect(getDefinitionByName('game.Stamp')).toBe(Stamp);
    expect(getDefinitionByName('game::Stamp')).toBe(Stamp);
    expect(getDefinitionByName('Array')).toBe(Array);
  });
});
