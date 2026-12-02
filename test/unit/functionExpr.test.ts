// Function expressions as arrow functions. Fixture_Classes only.
import { describe, expect, it } from 'vitest';
import type { SceneJson } from '../../template/runtime/scene';
import { planTranslate } from '../../src/translate/planTranslate';
import { tsSyntaxCheck } from '../../src/translate/tsSyntaxCheck';

const SRC = `package {
 import flash.display.MovieClip;
 import flash.events.Event;
 public dynamic class K extends MovieClip {
  public var score:int;
  public function K() { addFrameScript(0, frame1); }
  function frame1():* {
   var total:int = 3;
   var Update:Function = function():* {
     score += total;
     var inner:Function = function(e:Event):void { gotoAndStop(2); };
     addEventListener(Event.ENTER_FRAME, inner);
   };
   var SetupSound:Function = function named(volume:Number = 1):void { trace(volume, score); };
   Update();
   SetupSound();
   stage.addEventListener(Event.ENTER_FRAME, function(e:Event):void { Update(); });
  }
 }
}
`;

function translateK(): { text: string; kinds: string[] } {
  const sc = { formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: 'K' } } } as unknown as SceneJson;
  const c = planTranslate([{ className: 'K', source: SRC }], sc, tsSyntaxCheck).classes[0];
  return { text: c.text, kinds: c.diagnostics.map((d) => d.kind).filter((k) => k !== 'loose-type') };
}

describe('function expressions', () => {
  it('are arrow functions that keep the instance, the enclosing locals and their own parameters', () => {
    const { text, kinds } = translateK();
    expect(kinds).toEqual([]);
    expect(text).toMatch(/var Update: Function \| null = \(\) => \{\s*this\.score = \(this\.score \+ \(total\)\) \| 0;/);
    expect(text).toMatch(/var inner: Function \| null = \(e: Event \| null\) => \{\s*this\.gotoAndStop\(2\);\s*\};/);
    expect(text).toContain('var SetupSound: Function | null = (volume: number = 1) => {');
    expect(text).toMatch(/this\.stage\.addEventListener\(Event\.ENTER_FRAME, \(e: Event \| null\) => \{\s*Update\(\);\s*\}\);/);
    expect(text).toContain('Update();\n');
    expect(tsSyntaxCheck(text)).toEqual([]);
  });

  it('says so when a function expression uses this explicitly', () => {
    const src = 'package {\n public class K {\n  public var n:int;\n  public function f():void {\n   var g:Function = function():void { this.n = 1; };\n   var h:Function = function():void { n = 2; };\n  }\n }\n}\n';
    const sc = { formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: 'K' } } } as unknown as SceneJson;
    const c = planTranslate([{ className: 'K', source: src }], sc, tsSyntaxCheck).classes[0];
    expect(c.diagnostics.filter((d) => d.message.includes('inside a function expression')).map((d) => d.line)).toEqual([5]);
  });

  it('a local function declaration is a const arrow at the top of its function, nested ones too', () => {
    const src = 'package {\n import flash.events.Event;\n public class K {\n  public var n:int;\n  public function f(a:int):int {\n   var r:int = twice(a);\n   addHandler();\n   return r;\n   function twice(x:int):int { return x * 2 + n; }\n   function addHandler():void { var e:Event = null; n = helper(1); function helper(y:int):int { return y; } }\n  }\n }\n}\n';
    const sc = { formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: 'K' } } } as unknown as SceneJson;
    const c = planTranslate([{ className: 'K', source: src }], sc, tsSyntaxCheck).classes[0];
    expect(c.diagnostics.filter((d) => d.kind !== 'loose-type')).toEqual([]);
    expect(c.text).toContain("import { Event } from '../shim';");
    expect(c.text).toMatch(/public f\(a: number\): number \{\s*a = a \| 0;\s*const twice = \(x: number\) => \{\s*return x \* 2 \+ this\.n;\s*\};\s*const addHandler = \(\) => \{\s*const helper = /);
    expect(c.text).toMatch(/var r: number = \(twice\(a\)\) \| 0;\s*addHandler\(\);\s*return r;/);
    expect(tsSyntaxCheck(c.text)).toEqual([]);
  });
});
