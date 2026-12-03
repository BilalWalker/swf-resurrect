// On a file system that ignores case FFDec writes `Ǻ.as` and `ǻ_2.as`; the second script keeps its declared name
// (angry-birds-online `com.green.net.ǻ`).
import { describe, expect, it } from 'vitest';
import { caseCollisionName } from '../../src/translate/planTranslate';

describe('caseCollisionName', () => {
  it('gives the declared name of a script FFDec renamed with _<n>', () => {
    expect(caseCollisionName('com.green.net.ǻ_2', 'package com.green.net\n{\n   public class ǻ extends Object\n   {\n   }\n}\n')).toBe('com.green.net.ǻ');
    expect(caseCollisionName('a.Item_3', 'package a {\n public interface Item {}\n}')).toBe('a.Item');
    expect(caseCollisionName('Top_2', 'package {\n public class Top {}\n}')).toBe('Top');
  });

  it('keeps a name that really ends in _<n>, another package, or another class', () => {
    expect(caseCollisionName('a.Item_2', 'package a {\n public class Item_2 {}\n}')).toBeNull();
    expect(caseCollisionName('a.Item_2', 'package b {\n public class Item {}\n}')).toBeNull();
    expect(caseCollisionName('a.Item_2', 'package a {\n public class Other {}\n}')).toBeNull();
    expect(caseCollisionName('a.Item', 'package a {\n public class Item {}\n}')).toBeNull();
  });
});
