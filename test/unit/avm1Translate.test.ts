// AVM1 translator (contract point 2) on script text that FFDec 26.4.0 printed for the Ruffle avm1 tests named
// in each case. The output is checked as text where the shape matters, and run where the behaviour matters:
// test/support/avm1StandIn/rt.ts gives the contract's rt helpers with ECMAScript semantics (equal to AVM1's for
// SWF 7 and later in these cases); it is not the AVM1 runtime.
import { describe, expect, it } from 'vitest';
import { translateAvm1Unit } from '../../src/avm1/translate/translate';
import type { Avm1ScriptUnit, Avm1TranslateResult } from '../../src/avm1/types';
import { renderAvm1UnitFile } from '../../src/emit/avm1Files';
import { evalTranslated } from '../support/evalTranslated';
import { makeRt, makeScope } from '../support/avm1StandIn/rt';
import type { Avm1Object } from '../support/avm1StandIn/rt';
import { readFileSync } from 'node:fs';
import { runtimeFiles, typeCheckUnits } from '../support/avm1TypeCheck';

function unit(source: string, kind: Avm1ScriptUnit['kind'] = 'frame', extra: Partial<Avm1ScriptUnit> = {}): Avm1ScriptUnit {
  return {
    id: 'u', kind, owner: { type: 'root' }, frame: kind === 'frame' ? 1 : null, events: kind === 'button' || kind === 'clipEvent' ? ['press'] : [],
    className: null, sourcePath: 'scripts/frame_1/DoAction.as', source, ...extra,
  };
}

function ok(r: Avm1TranslateResult): string {
  if (!r.ok) throw new Error(`not translated: ${JSON.stringify(r.problems)}`);
  return r.code;
}

function code(source: string, kind: Avm1ScriptUnit['kind'] = 'frame', swfVersion = 8): string {
  return ok(translateAvm1Unit(unit(source, kind), { swfVersion }));
}

/** Runs units in order on one clip with the stand-in runtime and returns the trace lines. */
function run(units: Avm1ScriptUnit[], clip: Avm1Object = {}, classNames?: ReadonlySet<string>): string[] {
  const lines: string[] = [];
  const global: Avm1Object = { trace: (v: unknown) => lines.push(String(v)), Object, Array, Math, ASSetPropFlags: () => undefined };
  const rt = makeRt();
  const s = makeScope(clip, global);
  for (const u of units) {
    const body = ok(translateAvm1Unit(u, { swfVersion: 8, classNames }));
    const mod = evalTranslated(renderAvm1UnitFile(u, body), { '../../avm1/registry': {} });
    (mod.default as (self: Avm1Object, s: unknown, rt: unknown) => void)(clip, s, rt);
  }
  return lines;
}

describe('frame scripts (scope item a)', () => {
  it('goto_frame frame 4: free names through s, bare timeline calls as built-in actions, a member write through rt.set', () => {
    const src = 'trace("// frame 4");\nstop();\ntrace("// clip.run()");\nclip.run = function()\n{\n   trace("   // gotoAndStop(5)");\n   gotoAndStop(5);\n   trace(_currentframe);\n};\nclip.play();\n';
    expect(code(src)).toBe([
      's.trace?.("// frame 4");',
      'rt.targetAction(s, "stop");',
      's.trace?.("// clip.run()");',
      'rt.set(s.clip, "run", rt.fn(self, s, function (this: any) {',
      '  s.trace?.("   // gotoAndStop(5)");',
      '  rt.targetAction(s, "gotoAndStop", 5);',
      '  s.trace?.(s._currentframe);',
      '}));',
      's.clip?.play?.();',
    ].join('\n'));
  });

  it('timeline_function_def: a top-level function lives on the clip and is called through the scope', () => {
    const f1 = 'function global_function()\n{\n   trace("Global function call");\n}\ntrace("timeline frame 1");\n';
    const f2 = 'function global_trace(str)\n{\n   trace("Global trace called: " + str);\n}\ntrace("timeline frame 2");\n';
    const f3 = 'trace("timeline frame 3");\nglobal_function();\ntrace("just called global function");\nglobal_trace("traced from frame 3!");\ntrace("just called local function");\nstop();\n';
    expect(code(f2)).toBe('s.global_trace = rt.fn(self, s, function (this: any, str: any) {\n  s.trace?.(rt.add("Global trace called: ", str));\n});\ns.trace?.("timeline frame 2");');
    const clip: Avm1Object = { stop: () => undefined };
    expect(run([unit(f1), unit(f2), unit(f3)], clip)).toEqual([
      'timeline frame 1', 'timeline frame 2', 'timeline frame 3', 'Global function call', 'just called global function',
      'Global trace called: traced from frame 3!', 'just called local function',
    ]);
    expect(typeof clip.global_function).toBe('function');
  });

  it('set_interval tick: function locals stay TypeScript locals, != and += go through rt', () => {
    const src = 'function tick(param1, param2)\n{\n   var _loc1_ = "";\n   if(param1 != undefined)\n   {\n      _loc1_ += ": " + param1;\n   }\n   trace("TICK" + _loc1_);\n}\nvar ids = [];\n';
    expect(code(src)).toBe([
      's.tick = rt.fn(self, s, function (this: any, param1: any, param2: any) {',
      '  let _loc1_: any;',
      '  _loc1_ = "";',
      '  if (!rt.eq(param1, undefined)) {',
      '    _loc1_ = rt.add(_loc1_, rt.add(": ", param1));',
      '  }',
      '  s.trace?.(rt.add("TICK", _loc1_));',
      '});',
      's.ids = [];',
    ].join('\n'));
    const clip: Avm1Object = {};
    run([unit(src)], clip);
    clip.tick('A');
    expect(clip.ids).toEqual([]);
  });

  it('keeps loops, switch, try and labels with AVM1 conversions', () => {
    const src = [
      'var total = 0;',
      'var i = 0;',
      'while(i < 5)',
      '{',
      '   total += i;',
      '   i++;',
      '}',
      'for(var k in {a:1})',
      '{',
      '   trace(k);',
      '}',
      'switch(total)',
      '{',
      '   case 10:',
      '      trace("ten");',
      '      break;',
      '   default:',
      '      trace("other");',
      '}',
      'try',
      '{',
      '   throw "boom";',
      '}',
      'catch(e)',
      '{',
      '   trace("caught " + e);',
      '}',
      'finally',
      '{',
      '   trace("finally");',
      '}',
      'do',
      '{',
      '   i--;',
      '}',
      'while(i > 2);',
      'trace(i >= 2 ? "ge" : "lt");',
      'trace(typeof total);',
      'trace(-i * 2 - 1);',
    ].join('\n');
    expect(run([unit(src)])).toEqual(['a', 'ten', 'caught boom', 'finally', 'ge', 'number', '-5']);
  });

  it('evaluates postfix and compound updates with their AVM1 value', () => {
    const src = 'var a = "5";\nvar b = a++;\ntrace(b);\ntrace(a);\nvar o = {n:1};\no.n += 2;\ntrace(o.n);\ntrace(o.n++ + 10);\ntrace(++o.n);\nvar c = d = 3;\ntrace(c + d);\n';
    expect(run([unit(src)])).toEqual(['5', '6', '3', '13', '5', '6']);
  });

  it('gives a function that reads arguments an AVM1 arguments array with callee', () => {
    const src = 'function f()\n{\n   trace(arguments.length);\n   trace(arguments.join("-"));\n   trace(arguments.callee == f);\n}\nf(1,2,3);\n';
    expect(run([unit(src)])).toEqual(['3', '1-2-3', 'true']);
  });

  it('reads with blocks through rt.withScope', () => {
    const src = 'var o = {x:1};\nwith(o)\n{\n   x = 2;\n   trace(x);\n}\ntrace(o.x);\n';
    expect(code(src)).toContain('const $w1 = rt.withScope(s, s.o);');
    expect(run([unit(src)])).toEqual(['2', '2']);
  });

  it('splits a very long top-level script into parts called in order', () => {
    const src = Array.from({ length: 250 }, (_, i) => `trace(${i});`).join('\n');
    const c = code(src);
    expect(c).toContain('const $part1 = (): void => {');
    expect(c).toContain('const $part3 = (): void => {');
    expect(c.endsWith('$part1();\n$part2();\n$part3();')).toBe(true);
    expect(run([unit(src)])).toEqual(Array.from({ length: 250 }, (_, i) => String(i)));
  });
});

describe('button actions and clip events (scope item b)', () => {
  it('mouse_events: the on(...) header is dropped and this is self', () => {
    const src = 'on(press){\n   trace("pressed (" + this._xmouse + ", " + this._ymouse + ")");\n}\n';
    expect(code(src, 'button')).toBe('s.trace?.(rt.add(rt.add(rt.add(rt.add("pressed (", self._xmouse), ", "), self._ymouse), ")"));');
    expect(run([unit(src, 'button')], { _xmouse: 3, _ymouse: 4 })).toEqual(['pressed (3, 4)']);
  });

  it('clip_events: an onClipEvent body is translated like a frame script', () => {
    expect(code('onClipEvent(enterFrame){\n   trace("clip enterFrame");\n}\n', 'clipEvent')).toBe('s.trace?.("clip enterFrame");');
  });

  it('a DefineButton (version 1) script has no header', () => {
    expect(code('trace("x");\n', 'button')).toBe('s.trace?.("x");');
  });

  it('refuses a second event block in one file', () => {
    const r = translateAvm1Unit(unit('on(press){\n}\non(release){\n}\n', 'button'), { swfVersion: 8 });
    expect(r).toEqual({ ok: false, problems: [{ construct: 'event-header', line: 3, text: 'more than one event block in one script' }] });
  });
});

describe('handler properties, paths and clip properties (scope item c)', () => {
  it('clip_events frame 2: handler functions are written through rt.set', () => {
    const src = 'trace("frame 2");\nclip.onEnterFrame = function()\n{\n   trace("clip onEnterFrame");\n};\n';
    expect(code(src)).toContain('rt.set(s.clip, "onEnterFrame", rt.fn(self, s, function (this: any) {');
  });

  it('button_children: _parent, _name and an index read with ?.', () => {
    const src = 'trace(_name);\ntrace(_parent);\nvar n = _name;\ntrace(_parent[n]._name);\n';
    expect(code(src)).toBe('s.trace?.(s._name);\ns.trace?.(s._parent);\ns.n = s._name;\ns.trace?.(s._parent?.[s.n]?._name);');
  });

  it('writes this.x at the top level directly on self', () => {
    expect(code('this._x = 5;\nthis._y += 1;\n')).toBe('self._x = 5;\nself._y = rt.add(self._y, 1);');
  });
});

describe('clip functions, timers and built-in objects (scope item d)', () => {
  it('duplicate_movie_clip: the global clip functions stay global calls through the scope, target and depth as written', () => {
    // The runtime resolves the target (clip or path string, dot or slash) and takes off the 16384 of the global
    // duplicateMovieClip only when the call comes through the scope (template/avm1/clipObject.ts).
    const r = translateAvm1Unit(unit('duplicateMovieClip("src","clip1",16384);\nduplicateMovieClip("src",target,16384 + depth);\nremoveMovieClip(mc);\nduplicateMovieClip("/a/b","c",1);\nstartDrag("_root.c",true,0,0,10,10);\nremoveMovieClip(this);\n'), { swfVersion: 8 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.code).toBe([
      's.duplicateMovieClip?.("src", "clip1", 16384);',
      's.duplicateMovieClip?.("src", s.target, rt.add(16384, s.depth));',
      's.removeMovieClip?.(s.mc);',
      's.duplicateMovieClip?.("/a/b", "c", 1);',
      's.startDrag?.("_root.c", true, 0, 0, 10, 10);',
      's.removeMovieClip?.(self);',
    ].join('\n'));
    expect(r.limits).toEqual([]);
  });

  it('a class member named like a clip function is called as the member', () => {
    const c = ok(translateAvm1Unit(unit('class A\n{\n   function A()\n   {\n   }\n   function removeMovieClip(x)\n   {\n   }\n   function f()\n   {\n      removeMovieClip(1);\n   }\n}\n', 'class', { id: 'class_A', className: 'A', sourcePath: 'scripts/__Packages/A.as' }), { swfVersion: 8 }));
    expect(c).not.toContain('s.removeMovieClip');
  });

  it('attach_movie: method calls and object literals', () => {
    // The literal's properties are made last to first, as InitObject makes them (enumerate, prototype_enumerate).
    expect(code('var mc = _root.attachMovie("Clip","clip",0,{_x:100,_y:50,foo:"foo"});\n')).toBe('s.mc = s._root?.attachMovie?.("Clip", "clip", 0, { foo: "foo", _y: 50, _x: 100 });');
  });

  it('set_interval: setInterval, getTimer, Math and new go through the scope and rt', () => {
    expect(code('var id = setInterval(tick,800);\nvar t = getTimer();\nvar a = new Array(3);\nvar r = Math.floor(2.5);\n')).toBe(
      's.id = s.setInterval?.(s.tick, 800);\ns.t = s.getTimer?.();\ns.a = rt.construct(s.Array, [3]);\ns.r = s.Math?.floor?.(2.5);',
    );
  });

  it('lists a call that leaves the movie as a limit, not a problem', () => {
    const r = translateAvm1Unit(unit('getURL("http://example.com","_blank");\nfscommand("quit");\n'), { swfVersion: 8 });
    expect(r.ok && r.limits.map((l) => l.construct)).toEqual(['getURL', 'fscommand']);
  });

  it('reads eval of a literal name or dotted path, and set of a literal name', () => {
    expect(code('trace(eval("a.b"));\nset("v", 3);\n')).toBe('s.trace?.(s.a?.b);\n(s.v = 3);');
  });
});

describe('AS2 classes (scope item e)', () => {
  const cls = (name: string, src: string): Avm1ScriptUnit => unit(src, 'class', { id: `class_${name}`, className: name, sourcePath: `scripts/__Packages/${name}.as` });
  const SUPER = 'class Super\n{\n   function Super()\n   {\n      trace("Super constructor");\n   }\n   function work()\n   {\n      trace("Super work");\n   }\n}\n';
  const CHILD_B = 'class ChildB extends Super implements Blue\n{\n   function ChildB()\n   {\n      super();\n      trace("ChildA constructor");\n   }\n   function work()\n   {\n      super.work();\n      trace("ChildA work");\n   }\n}\n';

  it('extends_chain ChildB: defined on _global, extends and implements through rt, super through the captured superclass', () => {
    expect(ok(translateAvm1Unit(cls('ChildB', CHILD_B), { swfVersion: 8 }))).toBe([
      'const $g: any = s._global;',
      'if (!rt.toBoolean($g.ChildB)) {',
      '  const $C: any = rt.fn(self, s, function (this: any) {',
      '    $sup?.call(this);',
      '    s.trace?.("ChildA constructor");',
      '  });',
      '  $g.ChildB = $C;',
      '  const $sup: any = $g.Super;',
      '  rt.extends($C, $sup);',
      '  rt.implements($C, [$g.Blue]);',
      '  const $p: any = $C.prototype;',
      '  $p.work = rt.fn(self, s, function (this: any) {',
      '    $sup?.prototype?.work?.call(this);',
      '    s.trace?.("ChildA work");',
      '  });',
      '  s.ASSetPropFlags?.($p, null, 1);',
      '}',
    ].join('\n'));
  });

  it('extends_chain: constructors, super calls and instanceof with interfaces run as the reference output says', () => {
    const units = [
      cls('Red', 'interface Red\n{\n}\n'),
      cls('Pink', 'interface Pink extends Red\n{\n}\n'),
      cls('Super', SUPER),
      cls('Blue', 'interface Blue\n{\n}\n'),
      cls('ChildB', CHILD_B),
      cls('GrandchildBB', 'class GrandchildBB extends ChildB implements Pink\n{\n   function GrandchildBB()\n   {\n      super();\n      trace("GrandchildBB constructor");\n   }\n   function work()\n   {\n      super.work();\n      trace("GrandchildBB work");\n   }\n}\n'),
      unit('var obj = new GrandchildBB();\nobj.work();\ntrace(obj instanceof Super);\ntrace(obj instanceof Red);\ntrace(obj instanceof Blue);\ntrace(obj instanceof Pink);\ntrace(new ChildB() instanceof Pink);\n'),
    ];
    expect(run(units)).toEqual([
      'Super constructor', 'ChildA constructor', 'GrandchildBB constructor',
      'Super work', 'ChildA work', 'GrandchildBB work',
      'true', 'true', 'true', 'true',
      'Super constructor', 'ChildA constructor', 'false',
    ]);
  });

  it('array_sort_random Test: statics referenced without the class name, packages and getters', () => {
    const src = 'class a.b.Test\n{\n   static var rngState = 7;\n   var v = 1;\n   function Test()\n   {\n   }\n   static function rng()\n   {\n      rngState ^= rngState << 13;\n      return rngState;\n   }\n   function get value()\n   {\n      return v;\n   }\n}\n';
    const c = ok(translateAvm1Unit(cls('a.b.Test', src), { swfVersion: 8 }));
    expect(c).toContain('if (!rt.toBoolean($g.a)) $g.a = rt.construct(s.Object, []);');
    expect(c).toContain('if (!rt.toBoolean($g.a.b)) $g.a.b = rt.construct(s.Object, []);');
    expect(c).toContain('$C.rngState = 7;');
    expect(c).toContain('$C.rngState = (rt.toNumber($C.rngState) ^ (rt.toNumber($C.rngState) << 13));');
    expect(c).toContain('$p.v = 1;');
    expect(c).toContain('$p.__get__value = rt.fn(self, s, function (this: any) {\n    return this?.v;\n  });');
    expect(c).toContain('$p.addProperty?.("value", $p.__get__value, rt.fn(self, s, function (this: any) {}));');
  });

  it('a setter-only property gets an empty getter, as the Flash compiler emits (a null getter makes addProperty fail)', () => {
    const src = 'class Tr\n{\n   var oListener;\n   function Tr()\n   {\n   }\n   function set Listener(_o)\n   {\n      this.oListener = _o;\n   }\n}\n';
    const c = ok(translateAvm1Unit(cls('Tr', src), { swfVersion: 8 }));
    expect(c).toContain('$p.addProperty?.("Listener", rt.fn(self, s, function (this: any) {}), $p.__set__Listener);');
  });

  it('super.m() in a class without extends looks m up on Object.prototype instead of refusing the class', () => {
    const src = 'class Lone\n{\n   function Lone()\n   {\n   }\n   function tick()\n   {\n      super.doEnterFrame();\n      trace("tick");\n   }\n}\n';
    const c = ok(translateAvm1Unit(cls('Lone', src), { swfVersion: 8 }));
    expect(c).toContain('s.Object?.prototype?.doEnterFrame?.call(this);');
    expect(run([cls('Lone', src), unit('var l = new Lone();\nl.tick();\n')])).toEqual(['tick']);
  });

  it('a one-argument call of a class of the file is the AS2 cast: the value when it is an instance, else null', () => {
    const names = new Set(['Lvl', 'a.b.Other']);
    const LVL = 'class Lvl\n{\n   function Lvl()\n   {\n   }\n}\n';
    const use = unit('var list = [new Lvl(), 5];\nvar first = Lvl(list.shift());\ntrace(first instanceof Lvl);\ntrace(Lvl(list.shift()));\n');
    const c = ok(translateAvm1Unit(use, { swfVersion: 8, classNames: names }));
    expect(c).toContain('rt.cast(s.Lvl, ');
    expect(ok(translateAvm1Unit(unit('var o = a.b.Other(x);\n'), { swfVersion: 8, classNames: names }))).toContain('rt.cast(s.a?.b?.Other, s.x)');
    expect(run([cls('Lvl', LVL), use], {}, names)).toEqual(['true', 'null']);
  });

  it('without the class list, or for a local of that name, or with two arguments, it stays a call', () => {
    const names = new Set(['Lvl']);
    expect(ok(translateAvm1Unit(unit('var o = Lvl(x);\n'), { swfVersion: 8 }))).not.toContain('rt.cast');
    expect(ok(translateAvm1Unit(unit('function f(Lvl)\n{\n   return Lvl(1);\n}\n'), { swfVersion: 8, classNames: names }))).not.toContain('rt.cast');
    expect(ok(translateAvm1Unit(unit('var o = Lvl(1, 2);\n'), { swfVersion: 8, classNames: names }))).not.toContain('rt.cast');
  });

  it('refuses a class file whose class is not the exported one', () => {
    expect(translateAvm1Unit(cls('Other', SUPER), { swfVersion: 8 })).toEqual({
      ok: false, problems: [{ construct: 'class-name', line: 1, text: 'the file defines Super, expected Other' }],
    });
  });
});

describe('named problems: nothing is dropped silently', () => {
  const problems = (src: string, kind: Avm1ScriptUnit['kind'] = 'frame'): Array<[string, number]> => {
    const r = translateAvm1Unit(unit(src, kind), { swfVersion: 8 });
    return r.ok ? [] : r.problems.map((p) => [p.construct, p.line]);
  };
  it('names each construct with its line', () => {
    // tellTarget and ifFrameLoaded are translated now (see 'tellTarget' and 'ifFrameLoaded' below).
    expect(problems('ifFrameLoaded(5)\n{\n   play();\n}\n')).toEqual([]);
    // eval and set with a computed path are translated now (see 'computed eval and set' below); a wrong number of
    // arguments still is a named problem.
    expect(problems('var x = eval("/clip:" + n);\n')).toEqual([]);
    expect(problems('var x = eval();\n')).toEqual([['eval', 1]]);
    expect(problems('var x = eval("a" + n, 2);\n')).toEqual([['eval', 1]]);
    expect(problems('§§push(1);\n')).toEqual([['ffdec-stack-op', 1]]);
    // call(frame) is translated now (see 'call(frame)' below).
    expect(problems('trace(1)\ntrace(2) trace(3);\n')).toEqual([['syntax', 2]]);
    // A call of a path string is translated now (see 'a call of a path string' below).
    expect(problems('"/:foo"();\n')).toEqual([]);
    expect(problems('set(name + "x", 1);\n')).toEqual([]);
    expect(problems('set(name + "x");\n')).toEqual([['set', 1]]);
    expect(problems('trace(getProperty("/a/b",_x));\n')).toEqual([['target-path', 1]]);
  });
  it('a call of a path string: rt.callPath with the path and the arguments', () => {
    expect(ok(translateAvm1Unit(unit('stop();\n"../:play"();\n"/menu:show"(1, x);\n'), { swfVersion: 6 }))).toContain('rt.callPath(s, "../:play");');
    expect(ok(translateAvm1Unit(unit('"/menu:show"(1, x);\n'), { swfVersion: 6 }))).toContain('rt.callPath(s, "/menu:show", 1, s.x);');
  });
  it('names super reads that are not calls', () => {
    const r = translateAvm1Unit(unit('class A extends B\n{\n   function f()\n   {\n      var tp = super.p;\n   }\n}\n', 'class', { className: 'A' }), { swfVersion: 8 });
    expect(r).toEqual({ ok: false, problems: [{ construct: 'super-property', line: 5, text: 'super.p read without a call' }] });
  });
  it('lists the SWF version limit for SWF 6 and earlier', () => {
    const r = translateAvm1Unit(unit('trace(1);\n'), { swfVersion: 6 });
    expect(r.ok && r.limits.map((l) => l.construct)).toEqual(['swf-version']);
    const r8 = translateAvm1Unit(unit('trace(1);\n'), { swfVersion: 7 });
    expect(r8.ok && r8.limits).toEqual([]);
  });
});

describe('type check under the template tsconfig', () => {
  it('every translated unit of these cases type-checks against the contract types', () => {
    const sources: Array<[Avm1ScriptUnit['kind'], string]> = [
      ['frame', 'var a = 1;\nif(a === "1") trace(1 === 2);\nswitch(3)\n{\n   case "x":\n      break;\n}\ntrace((5).toString());\ntrace("ab".length + "ab".foo);\nfor(k in this) trace(k);\ndelete a;\ndelete " b";\nvar n = -a / 2 % 3 | 1 & ~a ^ 2 >>> 1;\nvar f = function(x){ return arguments.length > x ? x : arguments; };\n'],
      ['frame', 'function f(a, b){ var c = a; for(var i = 0; i < b; i++){ c += i; } return c; }\nvar o = new Object();\no.p = f(1, 2);\no["q"] = o.p--;\ntrace(o instanceof Object);\n'],
      ['class', 'class C extends D implements E\n{\n   static var s1;\n   var i1 = [1,2];\n   function C(x)\n   {\n      super(x);\n   }\n   static function sm()\n   {\n      return s1;\n   }\n   function set q(v)\n   {\n      i1 = v;\n   }\n}\n'],
    ];
    const units = sources.map(([kind, src], i) => {
      const u = unit(src, kind, { id: `u${i}`, className: kind === 'class' ? 'C' : null });
      return { unit: u, code: ok(translateAvm1Unit(u, { swfVersion: 8 })) };
    });
    expect(typeCheckUnits(units)).toEqual([]);
  });

  it('the check uses the runtime contract: its registry facade matches template/avm1/registry.ts', () => {
    const real = readFileSync('template/avm1/registry.ts', 'utf8');
    const facade = runtimeFiles().get('avm1/registry.ts') ?? '';
    expect(real).toContain("export type { Avm1Object, Avm1Runtime, Avm1Scope, Avm1UnitFn, Avm1UnitMeta } from './types';");
    expect(facade).toContain("export type { Avm1Object, Avm1Runtime, Avm1Scope, Avm1UnitFn, Avm1UnitMeta } from './types';");
    expect(real).toContain('export function registerAvm1Script(unitMeta: Avm1UnitMeta, fn: Avm1UnitFn): void {');
    expect(facade).toContain('export function registerAvm1Script(unitMeta: Avm1UnitMeta, fn: Avm1UnitFn): void {');
    expect(runtimeFiles().get('avm1/types.ts')).toBe(readFileSync('template/avm1/types.ts', 'utf8'));
  });
});

describe('string actions and the And / Or actions (swf4_actions_bool, logical_ops_swf4)', () => {
  it('compares and joins the word operators as strings', () => {
    expect(code('a = "cats" eq "cattle";')).toBe('s.a = (rt.toString("cats") === rt.toString("cattle"));');
    expect(code('a = "cats" lt "cattle";')).toBe('s.a = (rt.toString("cats") < rt.toString("cattle"));');
    expect(code('a = x add y;')).toBe('s.a = (rt.toString(s.x) + rt.toString(s.y));');
  });
  it('gives a boolean for and / or, reading both operands', () => {
    expect(code('a = x and y;')).toBe('s.a = [s.x, s.y].every(($x: any) => rt.toBoolean($x));');
    expect(code('a = x or y;')).toBe('s.a = [s.x, s.y].some(($x: any) => rt.toBoolean($x));');
    expect(code('a = x && y;')).not.toContain('every');
  });
});

describe('object literals are made last to first (enumerate, prototype_enumerate)', () => {
  it('writes the properties in reverse when computing the values has no effect', () => {
    expect(code('o = {a: 1, b: x, c: function () {}};')).toMatch(/^s\.o = \{ c: rt\.fn\(.*\), b: s\.x, a: 1 \};$/s);
  });
  it('still computes the values in written order when they have effects', () => {
    expect(code('o = {a: f(), b: g()};')).toBe('s.o = ((...$v: any[]) => ({ b: $v[1], a: $v[0] }))(s.f?.(), s.g?.());');
  });
});

describe("FFDec's placeholder for a script it could not decompile (getproperty, new_method_wrap)", () => {
  it('is a named problem, not a translated throw', () => {
    for (const src of ['throw new flash.errors.IllegalOperationError("Not decompiled due to error");\n', 'trace(1);\nthrow new Error("Not decompiled due to timeout");\n']) {
      const r = translateAvm1Unit(unit(src), { swfVersion: 8 });
      expect(r.ok).toBe(false);
      expect(!r.ok && r.problems[0]?.construct).toBe('ffdec-not-decompiled');
    }
    expect(translateAvm1Unit(unit('throw new Error("Not decompiled");\n'), { swfVersion: 8 }).ok).toBe(true);
  });
});

describe('tellTarget (tell_target, tell_target_invalid)', () => {
  it('runs the body in a scope whose base is the target; a top-level var goes to the target', () => {
    expect(code('tellTarget("clip2")\n{\n   var n = 2;\n   gotoAndPlay(n);\n}\n')).toBe(
      '{\n  const $t1 = rt.tellTarget(s, "clip2");\n  $t1.n = 2;\n  rt.timelineCall($t1, "gotoAndPlay", $t1.n);\n}',
    );
  });
  it('writes a timeline call with nothing computed as a target action and a computed frame as a timeline call', () => {
    // GotoFrame, GotoLabel, Play, Stop, NextFrame and PreviousFrame need the target clip; GotoFrame2 (a computed
    // frame) does not. tell_target_invalid has both forms.
    expect(code('tellTarget("/map")\n{\n   gotoAndStop(1);\n   gotoAndPlay("go");\n   stop();\n   play();\n   nextFrame();\n   prevFrame();\n}\n')).toBe(
      '{\n  const $t1 = rt.tellTarget(s, "/map");\n  rt.targetAction($t1, "gotoAndStop", 1);\n  rt.targetAction($t1, "gotoAndPlay", "go");\n  rt.targetAction($t1, "stop");\n  rt.targetAction($t1, "play");\n  rt.targetAction($t1, "nextFrame");\n  rt.targetAction($t1, "prevFrame");\n}',
    );
    expect(code('tellTarget("/map")\n{\n   gotoAndStop(n + 1);\n   a.stop();\n}\n')).toBe(
      '{\n  const $t1 = rt.tellTarget(s, "/map");\n  rt.timelineCall($t1, "gotoAndStop", rt.add($t1.n, 1));\n  $t1.a?.stop?.();\n}',
    );
    // Outside a tellTarget the same: a bare timeline call is the built-in action on the clip, never a look-up of
    // the name, so a clip that is itself named "play" does not take the call. A method call stays a method call.
    expect(code('gotoAndStop(1);\nstop();\nplay();\ngotoAndPlay(n);\nthis.play();\n')).toBe(
      'rt.targetAction(s, "gotoAndStop", 1);\nrt.targetAction(s, "stop");\nrt.targetAction(s, "play");\nrt.timelineCall(s, "gotoAndPlay", s.n);\nself.play?.();',
    );
    // Inside a with the action still goes to the clip, not to the with object, and no limit is listed any more.
    const w = translateAvm1Unit(unit('with(o)\n{\n   stop();\n}\n'), { swfVersion: 8 });
    expect(w.ok && w.code).toContain('rt.targetAction($w1, "stop");');
    expect(w.ok && w.limits).toEqual([]);
  });
  it('records no with-timeline limit for timeline calls in the body', () => {
    const r = translateAvm1Unit(unit('tellTarget(a) { stop(); }\n'), { swfVersion: 8 });
    expect(r.ok && r.limits.map((l) => l.construct)).toEqual([]);
  });
});

describe('computed eval and set, delete of a local', () => {
  it('resolves a computed eval at run time and hands the function locals over by name', () => {
    expect(code('eval("F.bb" + i).gotoAndStop("Start");\n')).toBe('rt.evalPath(s, rt.add("F.bb", s.i))?.gotoAndStop?.("Start");');
    const inFn = code('function f(a)\n{\n   var c = 1;\n   return eval("b" + a);\n}\n');
    expect(inFn).toContain('return rt.evalPath(s, rt.add("b", a), { a: () => a, c: () => c });');
  });
  it('keeps a literal eval a plain read', () => {
    expect(code('trace(eval("a.b"));\n')).toBe('s.trace?.(s.a?.b);');
  });
  it('resolves a computed set at run time, with a limit only where a local could be meant', () => {
    expect(code('set("n" + i, 5);\n')).toBe('rt.setPath(s, rt.add("n", s.i), 5);');
    const top = translateAvm1Unit(unit('set("n" + i, 5);\n'), { swfVersion: 8 });
    expect(top.ok && top.limits).toEqual([]);
    const fn = translateAvm1Unit(unit('function f()\n{\n   var c = 1;\n   set("n" + c, 5);\n}\n'), { swfVersion: 8 });
    expect(fn.ok && fn.limits.map((l) => [l.construct, l.line])).toEqual([['set-computed', 4]]);
  });
  it('sets a deleted local to undefined and lists the difference as a limit', () => {
    const r = translateAvm1Unit(unit('function f()\n{\n   var c = 1;\n   delete c;\n   return c;\n}\n'), { swfVersion: 8 });
    expect(r.ok && r.code).toContain('((c = undefined), true);');
    expect(r.ok && r.limits.map((l) => [l.construct, l.line])).toEqual([['delete-local', 4]]);
  });
});

describe('a pop from an empty stack (FFDec §§pop())', () => {
  it('is undefined in a script that never pushes, so a script wrapped in if(!§§pop()) runs its body', () => {
    const src = 'if(!§§pop())\n{\n   getURL("http://example.com","_blank");\n}\n';
    const r = translateAvm1Unit(unit(src), { swfVersion: 8 });
    expect(r.ok && r.code).toBe('if (!rt.toBoolean(undefined)) {\n  s.getURL?.("http://example.com", "_blank");\n}');
    expect(r.ok && r.limits.map((l) => [l.construct, l.line])).toEqual([['empty-stack-pop', 1], ['getURL', 3]]);
  });
  it('stays a named problem when the script pushes anywhere, or uses another stack form', () => {
    const problems = (src: string): Array<[string, number]> => {
      const r = translateAvm1Unit(unit(src), { swfVersion: 8 });
      return r.ok ? [] : r.problems.map((p) => [p.construct, p.line]);
    };
    expect(problems('§§push(1);\nif(!§§pop())\n{\n   stop();\n}\n')).toEqual([['ffdec-stack-op', 1]]);
    expect(problems('if(!§§pop())\n{\n   stop();\n}\n§§push(1);\n')).toEqual([['ffdec-stack-op', 1]]);
    expect(problems('trace(§§pop);\n')).toEqual([['ffdec-stack-op', 1]]);
    expect(problems('§§goto(addr12);\n')).toEqual([['ffdec-stack-op', 1]]);
  });
});

describe('ifFrameLoaded', () => {
  it('always runs its body, with the scene form too, and lists that as a limit', () => {
    // The usual loading loop: frame 1 waits for a frame, frame 2 goes back to 1. Skipping the body loops for ever.
    expect(code('ifFrameLoaded(27)\n{\n   gotoAndPlay(3);\n}\n')).toBe('{\n  rt.targetAction(s, "gotoAndPlay", 3);\n}');
    expect(code('ifFrameLoaded("Scene 2", 5)\n{\n   play();\n}\nstop();\n')).toBe('{\n  rt.targetAction(s, "play");\n}\nrt.targetAction(s, "stop");');
    const r = translateAvm1Unit(unit('ifFrameLoaded(27)\n{\n   gotoAndPlay(3);\n}\n'), { swfVersion: 8 });
    expect(r.ok && r.limits.map((l) => [l.construct, l.line])).toEqual([['ifFrameLoaded', 1]]);
  });
});

describe('call(frame) (call)', () => {
  it('is a call of the runtime function through the scope', () => {
    expect(code('call(5);\ncall("clip:label");\n')).toBe('s.call?.(5);\ns.call?.("clip:label");');
  });
});

describe('strict equality (strictly_equals)', () => {
  it('goes through rt.strictEq, where NaN equals NaN', () => {
    expect(code('a = x === y;\nb = x !== 1;\n')).toBe('s.a = rt.strictEq(s.x, s.y);\ns.b = !rt.strictEq(s.x, 1);');
  });
});

describe('with on undefined or null (with)', () => {
  it('skips the body when rt.withScope gives back the scope it was given', () => {
    expect(code('with(o)\n{\n   trace(1);\n}\n')).toBe('{\n  const $w1 = rt.withScope(s, s.o);\n  if ($w1 !== s) {\n    $w1.trace?.(1);\n  }\n}');
  });
});

describe('top-level var without a value (define_local)', () => {
  it('defines the name on the clip as undefined unless a scope has it', () => {
    expect(code('var a;\nvar b = 1;\n')).toBe('if (!("a" in s)) s.a = undefined;\ns.b = 1;');
    expect(code('function f()\n{\n   var c;\n}\n')).not.toContain('in s');
  });
});

describe('names FFDec escaped (§…§, left by an obfuscator)', () => {
  // gunblood: frame 1 defines the preloader as `function §case §()` and an enterFrame clip calls `_root["case "]()`.
  // AVM1 finds names by their text, so the translated code must use the name itself, not an identifier made from it.
  it('keeps the name itself for scope and member names, so a lookup by string finds it', () => {
    const out = code('function §case §()\n{\n   gotoAndStop(11);\n}\n_root.§set §.§\\x10!2§ = 1;\n');
    expect(out).toContain('s["case "] = ');
    expect(out).toContain('rt.set(s._root?.["set "], "\\u0010!2", 1);');
    expect(out).not.toContain('_x20_');
  });

  it('calls a function defined under an escaped name through the string form', () => {
    const lines = run([unit('function §case §()\n{\n   trace("loaded");\n}\nthis["case "]();\n')]);
    expect(lines).toEqual(['loaded']);
  });

  it('gives a local with an escaped name a TypeScript identifier, the same at each use', () => {
    const lines = run([unit('function f()\n{\n   var §in §= 2;\n   trace(§in § + 1);\n}\nf();\n')]);
    expect(lines).toEqual(['3']);
  });
});

describe('calls that leave the movie (avm1-limit)', () => {
  it('names getURL and loadMovie, but not loadVariables or loadVariablesNum, which read the side files', () => {
    const r = translateAvm1Unit(unit('getURL("a.html");\nloadMovie("b.swf", "c");\nloadVariables("d.txt", "e");\nloadVariablesNum("f.txt", 0);\n'), { swfVersion: 8 });
    if (!r.ok) throw new Error('not translated');
    expect(r.limits.map((l) => l.construct)).toEqual(['getURL', 'loadMovie']);
  });
});
