// A class that overrides only the getter (or only the setter) of an inherited accessor keeps the other half, as in
// AS3: the translator writes it to delegate to super. mario_crossover_3 CustomMovieClip overrides `get width` only,
// and `new MessageBoxBackground(...).width = w` threw "has only a getter". Fixture_Classes only.
import { describe, expect, it } from 'vitest';
import type { SceneJson } from '../../template/runtime/scene';
import { planTranslate } from '../../src/translate/planTranslate';
import { tsSyntaxCheck } from '../../src/translate/tsSyntaxCheck';
import { evalTranslated } from '../support/evalTranslated';

const sc = { formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: 'Main' } } } as unknown as SceneJson;

const base =
  'package a\n{\n   public class Base\n   {\n      protected var w:Number = 1;\n      protected var h:Number = 2;\n' +
  '      public function get width() : Number\n      {\n         return this.w;\n      }\n' +
  '      public function set width(v:Number) : void\n      {\n         this.w = v;\n      }\n' +
  '      public function get height() : Number\n      {\n         return this.h;\n      }\n' +
  '      public function set height(v:Number) : void\n      {\n         this.h = v;\n      }\n' +
  '   }\n}\n';
const child =
  'package a\n{\n   public class Child extends Base\n   {\n' +
  '      override public function get width() : Number\n      {\n         return super.width * 10;\n      }\n' +
  '      override public function set height(v:Number) : void\n      {\n         super.height = v + 1;\n      }\n' +
  '      public function get own() : int\n      {\n         return 3;\n      }\n' +
  '      override public function get ro() : int\n      {\n         return 8;\n      }\n' +
  '   }\n}\n';
const sprite =
  'package a\n{\n   import flash.display.Sprite;\n   public class Box extends Sprite\n   {\n' +
  '      override public function get width() : Number\n      {\n         return 4;\n      }\n' +
  '   }\n}\n';
const main = 'package\n{\n   import a.Box;\n   import a.Child;\n   public class Main\n   {\n      public var c:Child = new Child();\n      public var b:Box = new Box();\n   }\n}\n';

function run() {
  const out = planTranslate(
    [
      { className: 'Main', source: main },
      { className: 'a.Base', source: base },
      { className: 'a.Child', source: child },
      { className: 'a.Box', source: sprite },
    ],
    sc,
    tsSyntaxCheck,
  );
  const text = (name: string) => out.classes.find((c) => c.className === name)?.text ?? '';
  return { base: text('a.Base'), child: text('a.Child'), box: text('a.Box') };
}

describe('an override of one half of an accessor', () => {
  it('writes the missing half to delegate to super', () => {
    const { child } = run();
    expect(child).toContain('public override set width(value: any) {');
    expect(child).toContain('super.width = value;');
    expect(child).toContain('public override get height(): any {');
    expect(child).toContain('return super.height;');
  });

  it('adds nothing for an accessor that overrides nothing', () => {
    const { child } = run();
    expect(child).not.toContain('set own(');
  });

  it('adds no setter when the translated parent accessor is read-only', () => {
    const { child } = run();
    expect(child).toContain('get ro()');
    expect(child).not.toContain('set ro(');
  });

  it('delegates through a Shim parent, whose halves are not recorded', () => {
    const { box } = run();
    expect(box).toContain('public override set width(value: any) {');
  });

  it('keeps the inherited setter and getter working', () => {
    const t = run();
    const { Base } = evalTranslated(t.base, { '../shim': {} });
    const { Child } = evalTranslated(t.child, { '../shim': {}, './Base': { Base } });
    const c = new Child();
    c.width = 5;
    expect(c.width).toBe(50);
    c.height = 4;
    expect(c.height).toBe(5);
  });
});
