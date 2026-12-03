// A Dictionary reached through `[index]` and `.field` steps whose types are known gets the Map rewrite, as a
// Dictionary-typed name does. mario_crossover_3 CustomMovieClip: `this.STAT_VEC[f][obj]`, STAT_VEC a
// `Vector.<Dictionary>`. Fixture_Classes only.
import { describe, expect, it } from 'vitest';
import type { SceneJson } from '../../template/runtime/scene';
import { planTranslate } from '../../src/translate/planTranslate';
import { tsSyntaxCheck } from '../../src/translate/tsSyntaxCheck';

const sc = { formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: 'Main' } } } as unknown as SceneJson;

const holder =
  'package a\n{\n   import flash.utils.Dictionary;\n   public class Holder\n   {\n' +
  '      public var vec:Vector.<Dictionary> = new Vector.<Dictionary>();\n' +
  '      public var one:Dictionary = new Dictionary();\n' +
  '      public var list:Array = [];\n' +
  '      public function store(f:int, o:Object) : void\n      {\n' +
  '         if(this.vec[f] == null)\n         {\n            this.vec[f] = new Dictionary();\n         }\n' +
  '         this.vec[f][o] = [1,2];\n      }\n' +
  '      public function read(f:int, o:Object) : Array\n      {\n         var a:Array = this.vec[f][o];\n         return a;\n      }\n' +
  '      public function drop(f:int, o:Object) : Boolean\n      {\n         delete vec[f][o];\n         return o in this.vec[f];\n      }\n' +
  '      public function all(f:int) : int\n      {\n         var n:int = 0;\n         var v:Object = null;\n' +
  '         for each(v in this.vec[f])\n         {\n            n++;\n         }\n         return n + this.vec.length;\n      }\n' +
  '      public function arr(i:int, k:Object) : Object\n      {\n         return this.list[i][k];\n      }\n' +
  '   }\n}\n';
const main =
  'package\n{\n   import a.Holder;\n   public class Main\n   {\n' +
  '      public function f(h:Holder, o:Object) : Object\n      {\n         h.one[o] = 3;\n         h.vec[2][o] = h.one[o];\n         return h.vec[0][o];\n      }\n' +
  '   }\n}\n';

function run() {
  const out = planTranslate(
    [
      { className: 'Main', source: main },
      { className: 'a.Holder', source: holder },
    ],
    sc,
    tsSyntaxCheck,
  );
  return (name: string) => out.classes.find((c) => c.className === name)?.text ?? '';
}

describe('a Dictionary reached through an index or member chain', () => {
  it('reads, stores, deletes and tests keys through a Vector.<Dictionary> element', () => {
    const text = run()('a.Holder');
    expect(text).toContain('this.vec[f].set(o, [1,2])');
    expect(text).toContain('this.vec[f].get(o)');
    expect(text).toContain('this.vec[f].delete(o)');
    expect(text).toContain('this.vec[f].has(o)');
    expect(text).toContain('this.vec[f] = new Dictionary()');
    expect(text).toContain('this.vec.length');
  });

  it('walks the values of a Vector.<Dictionary> element', () => {
    expect(run()('a.Holder')).toMatch(/of \(?this\.vec\[f\]\??\.?values\(\)/);
  });

  it('leaves an untyped chain as index syntax', () => {
    expect(run()('a.Holder')).toContain('this.list[i][k]');
  });

  it('follows a field of a parameter typed as a class of the program', () => {
    const text = run()('Main');
    expect(text).toContain('h.one.set(o, 3)');
    expect(text).toContain('h.vec[2].set(o, h.one.get(o))');
    expect(text).toContain('h.vec[0].get(o)');
  });
});
