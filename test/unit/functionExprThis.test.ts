// `this` and `arguments.callee` inside function expressions. Fixture_Classes only.
import { describe, expect, it } from 'vitest';
import type { SceneJson } from '../../template/runtime/scene';
import { planTranslate } from '../../src/translate/planTranslate';
import { tsSyntaxCheck } from '../../src/translate/tsSyntaxCheck';

const SRC = `package {
 import flash.display.MovieClip;
 import flash.events.Event;
 public class M {
  public var k:int = 0;
  public static function doOnEnterFrame(mc:MovieClip):void {
   var f:Function = function(ev:Object):void {
    if ("onEnterFrame" in mc && mc.onEnterFrame) { mc.onEnterFrame(); }
    else { ev.target.removeEventListener(ev.type, arguments.callee); }
   };
   mc.addEventListener(Event.ENTER_FRAME, f);
  }
  public static function show(chk:MovieClip):void {
   chk["onEnterFrame"] = function():void {
    if (!this.parent) { delete this["onEnterFrame"]; return; }
    tick();
   };
  }
  public static function tick():void {}
  public static function showPre(opts:Object):void {
   var options:Object = { clip: opts.clip, ad_started: function():void { if (this.clip is MovieClip) { this.clip.stop(); } } };
   options.ad_started();
  }
  public function inst():void {
   var g:Function = function():void { k = 2; this.k = 3; };
  }
 }
}
`;

describe('function expressions: this and arguments.callee', () => {
  const sc = { formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: 'M' } } } as unknown as SceneJson;
  const c = planTranslate([{ className: 'M', source: SRC }], sc, tsSyntaxCheck).classes[0];
  it('in a static method, one that uses this is a function whose this is the receiver of the call', () => {
    expect(c.text).toMatch(/chk\["onEnterFrame"\] = function \(this: any\) \{\s*if \(!this\.parent\) \{\s*delete this\["onEnterFrame"\];/);
    expect(c.text).toContain('M.tick();');
  });
  it('in a static method, a handler in an object literal gets the object as this', () => {
    expect(c.text).toMatch(/ad_started: function \(this: any\) \{\s*if \(this\.clip instanceof MovieClip\) \{\s*this\.clip\.stop\(\);/);
  });
  it('arguments.callee is the function itself', () => {
    expect(c.text).toContain('var f: Function | null = (() => { const __callee = (ev: any) => {');
    expect(c.text).toContain('ev.target.removeEventListener(ev.type, __callee);');
    expect(c.text).toContain('}; return __callee; })();');
    expect(c.text).not.toContain('arguments.callee');
  });
  it('in an instance method, the arrow keeps the instance and an explicit this is reported', () => {
    expect(c.text).toMatch(/var g: Function \| null = \(\) => \{\s*this\.k = 2;\s*this\.k = 3;/);
    expect(c.diagnostics.filter((d) => d.kind === 'loose-type' && d.message.includes('"this" inside a function expression')).map((d) => d.line)).toEqual([25]);
    expect(tsSyntaxCheck(c.text)).toEqual([]);
  });
});
