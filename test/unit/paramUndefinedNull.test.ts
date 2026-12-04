// Real-games 14.6 (owner decision 20): a parameter declared Object, String, Array, a class or an interface holds null
// when the caller passes undefined, as AVM2 coerces an argument to its parameter type. mario_crossover_3
// `CustomMovieClip.convFrameToInt(param1:Object)` reads `labObj[param1]`; `Link.SHIELD_REMOVE_ARR` holds an
// `undefined`, which Flash reads as `labObj[null]` (the key "null", set for the unlabelled frames). Ours read
// `labObj["undefined"]`, got 0 and threw "frame is outside of range" from `new Link`. Fixture_Classes only.
import { describe, expect, it } from 'vitest';
import type { SceneJson } from '../../template/runtime/scene';
import { planTranslate } from '../../src/translate/planTranslate';
import { tsSyntaxCheck } from '../../src/translate/tsSyntaxCheck';
import { evalTranslated } from '../support/evalTranslated';

const sc = { formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: 'Main' } } } as unknown as SceneJson;

const clip =
  'package a\n{\n   public class Clip\n   {\n' +
  '      public var labObj:Object = {"null":3, "stand":1};\n' +
  '      public function Clip(p:Object = null)\n      {\n      }\n' +
  '      public function conv(param1:Object) : int\n      {\n         return int(this.labObj[param1]);\n      }\n' +
  '      public function kinds(o:Object, s:String, arr:Array, c:Clip, n:Number, b:Boolean, i:int, any:*, untyped) : Array\n      {\n' +
  '         return [o, s, arr, c, n, b, i, any, untyped];\n      }\n' +
  '      public function withDefault(o:Object = "d") : Object\n      {\n         return o;\n      }\n' +
  '      public function rest(...args) : int\n      {\n         return args.length;\n      }\n' +
  '      public function set target(v:Clip) : void\n      {\n         this.labObj.t = v;\n      }\n   }\n}\n';
const main = 'package\n{\n   import a.Clip;\n   public class Main\n   {\n      public var c:Clip = new Clip();\n   }\n}\n';

function text(): string {
  const out = planTranslate(
    [
      { className: 'Main', source: main },
      { className: 'a.Clip', source: clip },
    ],
    sc,
    tsSyntaxCheck,
  );
  return out.classes.find((c) => c.className === 'a.Clip')?.text ?? '';
}

function load() {
  const shim = { trace: () => undefined };
  return evalTranslated(text(), { '../shim': shim, '../../shim': shim }).Clip;
}

describe('an undefined argument is null in an Object- or class-typed parameter (14.6)', () => {
  it('reads obj[null] for an Object parameter given undefined (the Link form)', () => {
    const Clip = load();
    const c = new Clip();
    expect(c.conv(undefined)).toBe(3);
    expect(c.conv('stand')).toBe(1);
  });

  it('gives null to Object, String, Array and class parameters, and leaves the others', () => {
    const Clip = load();
    const r = new Clip().kinds(undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined, undefined);
    expect(r.slice(0, 4)).toEqual([null, null, null, null]);
    expect(r[4]).toBe(undefined);
    expect(r[5]).toBe(undefined);
    expect(r[6]).toBe(0);
    expect(r[7]).toBe(undefined);
    expect(r[8]).toBe(undefined);
  });

  it('keeps the default of a parameter that has one, and a rest parameter', () => {
    const Clip = load();
    const c = new Clip();
    expect(c.withDefault(undefined)).toBe('d');
    expect(c.rest(undefined, undefined)).toBe(2);
  });

  it('converts a setter argument too', () => {
    const Clip = load();
    const c = new Clip();
    c.target = undefined;
    expect(c.labObj.t).toBe(null);
  });

  it('writes one entry line per such parameter and stays valid TypeScript', () => {
    const t = text();
    expect(t).toContain('if (param1 === undefined) param1 = null!;');
    expect(t).not.toContain('if (n === undefined)');
    expect(t).not.toContain('if (any === undefined)');
    expect(t).not.toContain('if (p === undefined)');
    expect(tsSyntaxCheck(t)).toEqual([]);
  });
});
