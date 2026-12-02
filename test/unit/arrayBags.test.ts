// An Array read by property name (a bag of named values) is typed any. Fixture_Classes only.
import { describe, expect, it } from 'vitest';
import type { SceneJson } from '../../template/runtime/scene';
import { planTranslate } from '../../src/translate/planTranslate';
import { tsSyntaxCheck } from '../../src/translate/tsSyntaxCheck';

describe('Array bags', () => {
  it('types a field or local Array read by a non-Array property as any, and leaves other Arrays alone', () => {
    const src = 'package {\n public class K {\n  public var aSoundBox:Array = [];\n  public var list:Array = [];\n  public function f():void {\n   var box:Array = new Array();\n   box.music = 1;\n   aSoundBox.scMusic = 2;\n   list.push(this.aSoundBox.sStar);\n   trace(list.length);\n  }\n }\n}\n';
    const sc = { formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: 'K' } } } as unknown as SceneJson;
    const c = planTranslate([{ className: 'K', source: src }], sc, tsSyntaxCheck).classes[0];
    expect(c.text).toContain('public aSoundBox: any = [];');
    expect(c.text).toContain('public list: any[] | null = [];');
    expect(c.text).toContain('var box: any = new Array();');
    expect(c.diagnostics.filter((d) => d.message.includes('read by property name')).map((d) => d.kind)).toEqual(['loose-type', 'loose-type']);
  });
});
