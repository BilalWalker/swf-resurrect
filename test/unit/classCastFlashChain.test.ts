// Class(x) and Function(x) casts, and a Flash class written with its package. Fixture_Classes only.
import { describe, expect, it } from 'vitest';
import type { SceneJson } from '../../template/runtime/scene';
import { planTranslate } from '../../src/translate/planTranslate';
import { tsSyntaxCheck } from '../../src/translate/tsSyntaxCheck';

describe('Class and Function casts, flash.* chains', () => {
  it('writes Class(x) and Function(x) as their operand, and flash.errors.X as the Shim class with its import', () => {
    const src = 'package {\n import flash.utils.getDefinitionByName;\n public class K {\n  public function f(n:String):* {\n   var c:Class = Class(getDefinitionByName(n));\n   var g:Function = Function(c.make);\n   if (!c) throw new flash.errors.IllegalOperationError("Not decompiled due to error");\n   return new c();\n  }\n }\n}\n';
    const sc = { formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: 'K' } } } as unknown as SceneJson;
    const c = planTranslate([{ className: 'K', source: src }], sc, tsSyntaxCheck).classes[0];
    expect(c.text).toContain("import { IllegalOperationError, getDefinitionByName } from '../shim';");
    expect(c.text).toContain('var c: any = (getDefinitionByName(n) as any);');
    expect(c.text).toContain('var g: Function | null = (c.make as any);');
    expect(c.text).toContain('throw new IllegalOperationError("Not decompiled due to error");');
    expect(c.diagnostics.filter((d) => d.kind !== 'loose-type')).toEqual([]);
  });
});
