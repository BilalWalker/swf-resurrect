// Statements AS3 runs before super(...) stay before the call when they need no `this` but fields (bloons-tower-defense-5:
// `var url; this._debug = p; if (this._debug) url = A; else url = B; super(url, …)`). Fixture_Classes only.
import { describe, expect, it } from 'vitest';
import type { SceneJson } from '../../template/runtime/scene';
import { planTranslate } from '../../src/translate/planTranslate';
import { tsSyntaxCheck } from '../../src/translate/tsSyntaxCheck';
import { evalTranslated } from '../support/evalTranslated';

const BASE = `package {
 public class Remote {
  public var url:String;
  public function Remote(u:String, o:Object) {
   if (u == null) throw new Error("required argument was null");
   url = u;
  }
 }
}
`;
const LOGIN = `package {
 public class Login extends Remote {
  private static const LIVE:String = "live";
  private static const DEBUG:String = "debug";
  private var _debug:Boolean;
  public var seen:String;
  public function Login(name:String, debug:Boolean = false) {
   var u:String = null;
   this._debug = debug;
   if (this._debug) { u = DEBUG; } else { u = LIVE; }
   super(u, {"gamename": name});
   seen = url + ":" + _debug;
  }
 }
}
`;
const NEEDS_THIS = `package {
 public class Late extends Remote {
  public var n:int;
  public function Late() {
   var u:String = name();
   super("x", null);
   n = 2;
  }
  public function name():String { return "y"; }
 }
}
`;

const scene = (root: string): SceneJson =>
  ({ formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: root } } }) as unknown as SceneJson;

describe('statements before super(...)', () => {
  const text = (root: string, n: string = root): string => {
    const out = planTranslate([{ className: 'Remote', source: BASE }, { className: root, source: root === 'Login' ? LOGIN : NEEDS_THIS }], scene(root), tsSyntaxCheck);
    return out.classes.find((c) => c.className === n)!.text;
  };

  it('runs them before the call, with field writes kept in a local and assigned after it', () => {
    const t = text('Login');
    expect(t.indexOf('if (__pre__debug)')).toBeGreaterThan(0);
    expect(t.indexOf('if (__pre__debug)')).toBeLessThan(t.indexOf('super(u,'));
    expect(t).toContain('this._debug = __pre__debug;');
    expect(tsSyntaxCheck(t)).toEqual([]);
    const { Remote } = evalTranslated(text('Login', 'Remote'), { '../shim': { trace: () => undefined } });
    const { Login } = evalTranslated(t, { '../shim': { trace: () => undefined }, './Remote': { Remote } });
    expect(new Login('btd5').seen).toBe('live:false');
    expect(new Login('btd5', true).seen).toBe('debug:true');
  });

  it('keeps the old order when a statement before the call needs this (a method call)', () => {
    const t = text('Late');
    expect(t.indexOf('super("x", null)')).toBeLessThan(t.indexOf('this.name()'));
    expect(t).not.toContain('__pre_');
  });
});
