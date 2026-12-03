// A class that extends Dictionary is a Dictionary: its users and its own `this` get the Map rewrite. Fixture_Classes only.
import { describe, expect, it } from 'vitest';
import type { SceneJson } from '../../template/runtime/scene';
import { planTranslate } from '../../src/translate/planTranslate';
import { tsSyntaxCheck } from '../../src/translate/tsSyntaxCheck';

const sc = { formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: 'Main' } } } as unknown as SceneJson;

// super-mario-crossover: com.explodingRabbit.utils.CustomDictionary, and a subclass of it.
const custom =
  'package a.utils\n{\n   import flash.utils.Dictionary;\n   public dynamic class CD extends Dictionary\n   {\n' +
  '      public function CD(weak:Boolean = false)\n      {\n         super(weak);\n      }\n' +
  '      public function add(k:Object) : void\n      {\n         if(!this[k])\n         {\n            this[k] = k;\n         }\n      }\n' +
  '      public function clear() : void\n      {\n         var k:Object = null;\n         for(k in this)\n         {\n            delete this[k];\n         }\n      }\n' +
  '      public function holds(v:Object) : Boolean\n      {\n         var e:Object = null;\n         for each(e in this)\n         {\n            if(e == v) return true;\n         }\n         return false;\n      }\n' +
  '   }\n}\n';
const nested = 'package a.utils\n{\n   public dynamic class NestedCD extends CD\n   {\n   }\n}\n';
const main =
  'package\n{\n   import a.utils.CD;\n   import a.utils.NestedCD;\n   public class Main\n   {\n' +
  '      private var n:NestedCD = new NestedCD();\n' +
  '      public function f(d:CD) : int\n      {\n         var s:int = 0;\n         var v:int = 0;\n         d[1] = 2;\n' +
  '         for each(v in d)\n         {\n            s += v;\n         }\n         n[d] = d;\n         return s;\n      }\n' +
  '   }\n}\n';

function run() {
  const out = planTranslate(
    [
      { className: 'Main', source: main },
      { className: 'a.utils.CD', source: custom },
      { className: 'a.utils.NestedCD', source: nested },
    ],
    sc,
    tsSyntaxCheck,
  );
  return (name: string) => out.classes.find((c) => c.className === name)?.text ?? '';
}

describe('a subclass of Dictionary', () => {
  it('is a Dictionary to its users, through any depth of translated classes', () => {
    const text = run()('Main');
    expect(text).toContain('d.set(1, 2)');
    expect(text).toContain('of (d?.values() ?? [])');
    expect(text).toContain('this.n.set(d, d)');
    expect(text).not.toContain('d[');
  });

  it('is a Dictionary to itself: bare this', () => {
    const text = run()('a.utils.CD');
    expect(text).toContain('this.get(k)');
    expect(text).toContain('this.set(k, k)');
    expect(text).toContain('of this.keys()');
    expect(text).toContain('this.delete(k)');
    expect(text).toContain('of this.values()');
    expect(text).not.toContain('this[');
  });
});
