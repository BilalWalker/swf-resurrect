// AVM1 runtime behaviour on synthetic scenes: scope, rt helpers, errors, Named_Limits, input, depths, timers.
import { afterEach, describe, expect, it } from 'vitest';
import { MovieClip } from '../../template/shim/MovieClip';
import { frameUnit, clipEventUnit, buttonUnit, type HandUnit } from '../support/avm1RuntimeHarness';
import { button, entry, sceneOf, setAvm1FileLengthForNextStart, sprite, start, type Started } from '../support/avm1RuntimeScene';

let current: Started | null = null;
function run(...args: Parameters<typeof start>): Started {
  current = start(...args);
  return current;
}
afterEach(() => {
  current?.done();
  current = null;
});

describe('scope', () => {
  it('a free name written by a frame script lives on the clip; a missing one reads undefined', () => {
    const units: HandUnit[] = [
      frameUnit('f1', 'root', 1, (self, s) => {
        s.score = 5;
        s.trace(s.missing);
        s.trace(self.score);
      }),
      frameUnit('f2', 'root', 2, (self, s) => {
        s.trace(s.score);
        s.stop();
      }),
    ];
    const t = run(sceneOf(sprite([[], []])), units);
    t.step();
    expect(t.lines).toEqual(['undefined', '5', '5']);
  });
  it('_global is read through the scope but a write goes to the clip', () => {
    const t = run(sceneOf(sprite([[]])), [
      frameUnit('f1', 'root', 1, (self, s) => {
        s._global.g = 'global';
        s.trace(s.g);
        s.g = 'clip';
        s.trace(s._global.g);
        s.trace(self.g);
      }),
    ]);
    expect(t.lines).toEqual(['global', 'global', 'clip']);
  });
  it('rt.withScope reads the with object first and writes there only when it holds the name', () => {
    const t = run(sceneOf(sprite([[]])), [
      frameUnit('f1', 'root', 1, (self, s, rt) => {
        s.o = { a: 1 };
        s.a = 'clip a';
        const w = rt.withScope(s, s.o);
        s.trace(w.a);
        w.a = 2;
        w.b = 3;
        s.trace(s.o.a);
        s.trace(s.o.b);
        s.trace(s.b);
      }),
    ]);
    expect(t.lines).toEqual(['1', '2', 'undefined', '3']);
  });
  it('a function keeps the scope it was defined in (goto_frame), and `this` through the scope is the caller clip', () => {
    const scene = sceneOf(sprite([[entry(1, 2, 'kid')]]), { '2': sprite([[]]) });
    const t = run(scene, [
      frameUnit('f1', 'root', 1, (self, s, rt) => {
        s.where = 'root';
        s._global.who = rt.fn(self, s, function (this: any) {
          s.trace(s.where);
          s.trace(rt.toString(this));
        });
      }),
      frameUnit('kid1', 2, 1, (self, s) => {
        s.where = 'kid';
        s.who();
      }),
    ]);
    expect(t.lines).toEqual(['root', '_level0.kid']);
  });
});

describe('class units in the translator shape', () => {
  /** The shape of src/avm1/translate (wip/as2-unpack 419d000): guard, `_global.X` set before rt.extends. */
  const classUnitOf = (name: string, sup: string | null, trace: string): HandUnit => ({
    meta: { id: `class_${name}`, kind: 'class', owner: { type: 'sprite', characterId: 9 }, frame: null, events: [], className: name },
    fn: (self, s, rt) => {
      const $g: any = s._global;
      if (!rt.toBoolean($g[name])) {
        const $C: any = rt.fn(self, s, function (this: any) {
          $sup?.call(this);
          s.trace?.(trace);
        });
        $g[name] = $C;
        const $sup: any = sup === null ? undefined : $g[sup];
        if (sup !== null) rt.extends($C, $sup);
        s.ASSetPropFlags?.($C.prototype, null, 1);
      }
    },
  });
  it('a subclass registered before its superclass is defined again after it, with the superclass', () => {
    const t = run(sceneOf(sprite([[]])), [
      classUnitOf('Sub', 'Base', 'Sub constructor'),
      classUnitOf('Base', null, 'Base constructor'),
      frameUnit('f1', 'root', 1, (self, s, rt) => {
        const o = rt.construct(s.Sub, []);
        s.trace(rt.instanceOf(o, s.Base));
      }),
    ]);
    expect(t.errors).toEqual([]);
    expect(t.lines).toEqual(['Base constructor', 'Sub constructor', 'true']);
  });
  it('a class whose superclass never comes is reported by name', () => {
    const t = run(sceneOf(sprite([[]])), [classUnitOf('Orphan', 'Missing', 'x')]);
    expect(t.errors).toEqual([{ site: 'AVM1 class Orphan', message: 'rt.extends: the superclass is undefined' }]);
  });
});

describe('SWF 6 names without case', () => {
  it('finds variables, children, methods, path names and _global entries whatever the case; SWF 7 does not', () => {
    const scene = sceneOf(sprite([[entry(1, 2, 'clip')]]), { '2': sprite([[]]) });
    const body = (self: any, s: any): void => {
      s.foo = 'foo';
      s.trace(s.FOO);
      s.FoO = 'bar';
      s.trace(s.foo);
      s.trace(s.CLIP);
      s.trace(s.clip._X);
      s.trace(s._LeVeL0);
      s.trace(typeof s.TRACE);
      s.trace(typeof self.GOTOANDSTOP);
    };
    const t6 = run(scene, [frameUnit('f1', 'root', 1, body)], { swfVersion: 6 });
    expect(t6.lines).toEqual(['foo', 'bar', '_level0.clip', '0', '_level0', 'function', 'function']);
    expect(t6.limits()).toContain('avm1-swf6-object-case');
    t6.done();
    const t7 = run(scene, [frameUnit('f1', 'root', 1, body)], { swfVersion: 7 });
    expect(t7.lines).toEqual(['undefined', 'foo', 'undefined', '0', 'undefined', 'undefined', 'undefined']);
  });
});

describe('rt helpers', () => {
  it('construct, prototype methods, instanceOf, keys, del and set on undefined', () => {
    const t = run(sceneOf(sprite([[]])), [
      frameUnit('f1', 'root', 1, (self, s, rt) => {
        const P = rt.fn(self, s, function (this: any, n: any) {
          this.n = n;
        });
        P.prototype.twice = rt.fn(self, s, function (this: any) {
          return this.n * 2;
        });
        const o = rt.construct(P, [21]);
        s.trace(o.twice());
        s.trace(rt.instanceOf(o, P));
        s.trace(rt.instanceOf(o, s.Object));
        s.trace(rt.instanceOf(3, s.Number));
        s.trace(rt.typeOf(self));
        // The newest property first (new_object_enumerate); this object is made directly, b before a.
        s.trace(rt.keys({ b: 1, a: 2 }).join(','));
        s.trace(rt.del(o, 'n'));
        s.trace(o.n);
        rt.set(undefined, 'x', 1);
        s.trace(rt.del(undefined, 'x'));
      }),
    ]);
    expect(t.lines).toEqual(['42', 'true', 'true', 'false', 'movieclip', 'a,b', 'true', 'undefined', 'false']);
  });
  it('rt.keys of a clip lists its variables and its named children', () => {
    const scene = sceneOf(sprite([[entry(1, 2, 'kid')]]), { '2': sprite([[]]) });
    const t = run(scene, [
      frameUnit('f1', 'root', 1, (self, s, rt) => {
        s.v = 1;
        s.trace(rt.keys(self).join(','));
      }),
    ]);
    expect(t.lines).toEqual(['v,kid']);
  });
});

describe('errors and Named_Limits', () => {
  it('a throwing frame script is reported by site and the next script still runs', () => {
    const t = run(sceneOf(sprite([[], []])), [
      frameUnit('f1', 'root', 1, () => {
        throw new Error('boom');
      }),
      frameUnit('f2', 'root', 2, (self, s) => {
        s.trace('frame 2');
        s.stop();
      }),
    ]);
    t.step();
    expect(t.errors).toEqual([{ site: 'frame script root frame 1', message: 'boom' }]);
    expect(t.lines).toEqual(['frame 2']);
  });
  it('unsupported classes, functions and methods record a Named_Limit by name', () => {
    const t = run(sceneOf(sprite([[]])), [
      frameUnit('f1', 'root', 1, (self, s, rt) => {
        // Sound and LoadVars are classes of their own now (see 'Sound (silent)', avm1Runtime.loadVars); XMLSocket is
        // still not implemented.
        const sock = rt.construct(s.XMLSocket, []);
        sock.connect('x', 1);
        s.loadMovie('a.swf', 1);
        self.createTextField('t', 1, 0, 0, 10, 10);
        s.trace(s._root.attachMovie('x', 'y', 1));
      }),
    ]);
    expect(t.lines).toEqual(['undefined']);
    expect(t.limits()).toEqual(
      expect.arrayContaining(['avm1-unsupported:XMLSocket', 'avm1-unsupported:XMLSocket.connect', 'avm1-unsupported:MovieClip.loadMovie', 'avm1-unsupported:MovieClip.createTextField', 'avm1-exports-missing']),
    );
  });
  it('an event this runtime never sends is named at start', () => {
    const t = run(sceneOf(sprite([[entry(1, 2, 'c')]]), { '2': sprite([[]]) }), [clipEventUnit('ce', 'root', 1, 1, ['launch'], () => undefined)]);
    expect(t.limits()).toContain('avm1-event:launch');
  });
});

describe('keyboard', () => {
  it('Key.isDown, Key.getCode, Key listeners, onClipEvent(keyDown) and button keyPress', () => {
    const scene = sceneOf(sprite([[entry(1, 2, 'c'), entry(2, 3, 'b')]]), { '2': sprite([[]]), '3': button([entry(1, 1)]) });
    const t = run(scene, [
      frameUnit('f1', 'root', 1, (self, s) => {
        s.l = { onKeyDown: () => s.trace(`listener ${s.Key.getCode()} ${s.Key.isDown(37)}`) };
        s.Key.addListener(s.l);
      }),
      clipEventUnit('ce', 'root', 1, 1, ['keyDown'], (self, s) => s.trace(`clip keyDown ${s._name}`)),
      buttonUnit('bk', 3, ['keyPress:1'], (self, s) => s.trace(`keyPress on ${String(self)}`)),
      buttonUnit('ba', 3, ['keyPress:97'], (self, s) => s.trace('keyPress a')),
    ]);
    // Ours, not compared with Flash or Ruffle: Key listeners first, then clip key events and button keyPress actions
    // newest object first (the button at depth 2 is newer than the clip at depth 1).
    t.player.dispatchKey('keyDown', 37);
    expect(t.lines).toEqual(['listener 37 true', 'keyPress on _level0', 'clip keyDown c']);
    t.player.dispatchKey('keyUp', 37);
    t.lines.length = 0;
    t.player.dispatchKey('keyDown', 65);
    expect(t.lines).toEqual(['listener 65 false', 'keyPress a', 'clip keyDown c']);
    expect(t.limits()).toContain('avm1-keyPress-case');
  });
});

describe('mouse', () => {
  it('a clip with onPress / onRelease is a button: press, release, rollOver, rollOut, releaseOutside', () => {
    const scene = sceneOf(sprite([[entry(1, 2, 'c', 10, 10)]]), { '2': sprite([[entry(1, 1)]]) });
    const t = run(scene, [
      frameUnit('f1', 'root', 1, (self, s, rt) => {
        for (const name of ['onPress', 'onRelease', 'onReleaseOutside', 'onRollOver', 'onRollOut']) {
          rt.set(s.c, name, rt.fn(self, s, function (this: any) {
            s.trace(`${name} ${String(this._name)}`);
          }));
        }
      }),
    ]);
    t.player.dispatchMouseMove(20, 20);
    t.player.dispatchMouseDown(20, 20);
    t.player.dispatchMouseUp(20, 20);
    t.player.dispatchMouseDown(20, 20);
    t.player.dispatchMouseMove(150, 150);
    t.player.dispatchMouseUp(150, 150);
    expect(t.lines).toEqual(['onRollOver c', 'onPress c', 'onRelease c', 'onPress c', 'onReleaseOutside c']);
  });
  it('a button handler property gets `this` = the button; button actions run on the parent', () => {
    const scene = sceneOf(sprite([[entry(1, 3, 'b')]]), { '3': button([entry(1, 1)]) });
    const t = run(scene, [
      frameUnit('f1', 'root', 1, (self, s, rt) => {
        rt.set(s.b, 'onRelease', rt.fn(self, s, function (this: any) {
          s.trace(`handler ${String(this)}`);
        }));
      }),
      buttonUnit('br', 3, ['release'], (self, s) => s.trace(`action ${String(self)}`)),
    ]);
    t.player.dispatchClick(5, 5);
    expect(t.lines).toEqual(['action _level0', 'handler _level0.b']);
  });
  it('a clip or shape that is no button does not take the mouse from a button below it', () => {
    // Depth 1: the button. Depth 2: a plain clip over it. Depth 3: a bare shape over both. AVM1 picks the button.
    const scene = sceneOf(sprite([[entry(1, 3, 'b'), entry(2, 2, 'cover'), entry(3, 1)]]), { '2': sprite([[entry(1, 1)]]), '3': button([entry(1, 1)]) });
    const t = run(scene, [
      buttonUnit('bp', 3, ['press'], (self, s) => s.trace('press')),
      buttonUnit('br', 3, ['release'], (self, s) => s.trace('release')),
    ]);
    t.player.dispatchClick(5, 5);
    expect(t.lines).toEqual(['press', 'release']);
  });
  it('the topmost button wins, and a clip with a button handler above a button takes the mouse', () => {
    const scene = sceneOf(sprite([[entry(1, 3, 'low'), entry(2, 2, 'c'), entry(3, 1)]]), { '2': sprite([[entry(1, 1)]]), '3': button([entry(1, 1)]) });
    const t = run(scene, [
      frameUnit('f1', 'root', 1, (self, s, rt) => {
        rt.set(s.c, 'onRelease', rt.fn(self, s, function (this: any) {
          s.trace(`clip ${String(this)}`);
        }));
      }),
      buttonUnit('br', 3, ['release'], (self, s) => s.trace('button')),
    ]);
    t.player.dispatchClick(5, 5);
    expect(t.lines).toEqual(['clip _level0.c']);
    // Outside every shape nothing is picked.
    t.lines.length = 0;
    t.player.dispatchClick(150, 150);
    expect(t.lines).toEqual([]);
  });
  it('a clip that acts as a button takes the mouse from a button inside it, unless the clip is disabled', () => {
    // root > c (onPress) > b (a button with on(press)). AVM1 picks from the root down: c wins.
    const scene = sceneOf(sprite([[entry(1, 2, 'c')]]), { '2': sprite([[entry(1, 3, 'b')]]), '3': button([entry(1, 1)]) });
    const t = run(scene, [
      frameUnit('f1', 'root', 1, (self, s, rt) => {
        rt.set(s.c, 'onPress', rt.fn(self, s, function (this: any) {
          s.trace('clip');
        }));
      }),
      buttonUnit('bp', 3, ['press'], (self, s) => s.trace('button')),
    ]);
    t.player.dispatchClick(5, 5);
    expect(t.lines).toEqual(['clip']);
    t.lines.length = 0;
    t.engine.root.obj['c'].enabled = false;
    t.player.dispatchClick(5, 5);
    expect(t.lines).toEqual(['button']);
  });
  it('a frame with clip actions of its own for a kept child starts a new instance with those actions', () => {
    // The same symbol at the same depth in frames 1 to 3; frame 1 places it with onClipEvent(load), frame 3 places it
    // again with on(press) (a start button at the end of a fade-in). The handler of frame 3 has to answer the click.
    const scene = sceneOf(sprite([[entry(1, 2)], [entry(1, 2)], [entry(1, 2)]]), { '2': sprite([[entry(1, 1)], [entry(1, 1)]]) });
    const t = run(scene, [
      clipEventUnit('a1', 'root', 1, 1, ['load'], (self, s) => s.trace(`load 1 ${s._name}`)),
      clipEventUnit('a1u', 'root', 1, 1, ['unload'], (self, s) => s.trace(`unload 1 ${s._name}`)),
      clipEventUnit('c3l', 'root', 3, 1, ['load'], (self, s) => s.trace(`load 3 ${s._name} frame ${s._currentframe}`)),
      clipEventUnit('c3p', 'root', 3, 1, ['press'], (self, s) => s.trace(`press ${s._name}`)),
      frameUnit('f3', 'root', 3, (self, s) => s.stop()),
    ]);
    t.player.dispatchClick(5, 5);
    expect(t.lines).toEqual(['load 1 instance1']);
    t.step();
    t.player.dispatchClick(5, 5);
    expect(t.lines).toEqual(['load 1 instance1']);
    t.step();
    expect(t.lines).toEqual(['load 1 instance1', 'unload 1 instance1', 'load 3 instance2 frame 1']);
    t.player.dispatchClick(5, 5);
    expect(t.lines.at(-1)).toBe('press instance2');
    // Staying on the frame places nothing again.
    t.step();
    expect(t.lines.filter((l) => l.startsWith('load 3'))).toHaveLength(1);
  });
  it('a goto straight to that frame gives the instance the clip actions of that frame', () => {
    const scene = sceneOf(sprite([[entry(1, 2)], [entry(1, 2)], [entry(1, 2)]]), { '2': sprite([[entry(1, 1)]]) });
    const t = run(scene, [
      frameUnit('f1', 'root', 1, (self, s) => s.gotoAndStop(3)),
      clipEventUnit('a1', 'root', 1, 1, ['press'], (self, s) => s.trace('press 1')),
      clipEventUnit('c3p', 'root', 3, 1, ['press'], (self, s) => s.trace('press 3')),
    ]);
    t.player.dispatchClick(5, 5);
    expect(t.lines).toEqual(['press 3']);
  });
  it('startDrag follows the pointer and stopDrag ends it', () => {
    const scene = sceneOf(sprite([[entry(1, 2, 'c')]]), { '2': sprite([[entry(1, 1)]]) });
    const t = run(scene, [frameUnit('f1', 'root', 1, (self, s) => s.c.startDrag(true))]);
    t.player.dispatchMouseMove(50, 60);
    const c = t.player.root._children[0]!;
    expect([c.x, c.y]).toEqual([50, 60]);
    t.engine.stopDrag();
    t.player.dispatchMouseMove(70, 80);
    expect([c.x, c.y]).toEqual([50, 60]);
  });
});

describe('display', () => {
  const scene = sceneOf(sprite([[entry(1, 2, 'a')]]), { '2': sprite([[entry(1, 1)]]) });
  it('getDepth, getNextHighestDepth, swapDepths and getInstanceAtDepth keep the child list in depth order', () => {
    const t = run(scene, [
      frameUnit('f1', 'root', 1, (self, s) => {
        s.trace(s.a.getDepth());
        s.trace(self.getNextHighestDepth());
        s.a.duplicateMovieClip('b', 5);
        s.a.duplicateMovieClip('c', 2);
        s.trace(self.getNextHighestDepth());
        s.b.swapDepths(1);
        s.trace(`${s.b.getDepth()} ${s.c.getDepth()}`);
        s.c.swapDepths(s.b);
        s.trace(`${s.b.getDepth()} ${s.c.getDepth()}`);
        s.trace(self.getInstanceAtDepth(2)._name);
      }),
    ]);
    expect(t.lines).toEqual(['-16383', '0', '6', '1 2', '2 1', 'b']);
    expect(t.player.root._children.map((c) => c.name)).toEqual(['a', 'c', 'b']);
  });
  it('the root gets onEnterFrame every frame; _x, _alpha, _xscale and _rotation follow AVM1 units', () => {
    const t = run(scene, [
      frameUnit('f1', 'root', 1, (self, s, rt) => {
        s.n = 0;
        self.onEnterFrame = rt.fn(self, s, function () {
          s.n = s.n + 1;
        });
        s.a._x = 10.03;
        s.a._alpha = 50;
        s.a._xscale = 200;
        s.a._rotation = 270;
        s.trace(`${s.a._x} ${s.a._alpha} ${s.a._xscale} ${s.a._rotation}`);
      }),
    ]);
    t.step(3);
    expect(t.lines).toEqual(['10.05 50 200 -90']);
    expect(t.engine.root.obj['n']).toBe(3);
  });
  it('Color.setRGB sets a colour offset on the clip node', () => {
    const t = run(scene, [frameUnit('f1', 'root', 1, (self, s, rt) => rt.construct(s.Color, [s.a]).setRGB(0xff0000))]);
    expect(t.backend.nodes.some((n) => n.colorOffset !== null && n.colorOffset[4] === 255 && n.colorOffset[5] === 0)).toBe(true);
  });
  it('hitTest with a point uses the stage bounds of the clip', () => {
    const t = run(sceneOf(sprite([[entry(1, 2, 'a', 100, 100)]]), { '2': sprite([[entry(1, 1)]]) }), [
      frameUnit('f1', 'root', 1, (self, s) => s.trace(`${s.a.hitTest(110, 110)} ${s.a.hitTest(10, 10)}`)),
    ]);
    expect(t.lines).toEqual(['true false']);
  });
  it('a goto from a button handler runs the target frame script after the handler', () => {
    const t = run(sceneOf(sprite([[entry(1, 3, 'b')], [entry(1, 3, 'b')]]), { '3': button([entry(1, 1)]) }), [
      frameUnit('f1', 'root', 1, (self, s) => s.stop()),
      frameUnit('f2', 'root', 2, (self, s) => s.trace('frame 2')),
      buttonUnit('br', 3, ['release'], (self, s) => {
        s.gotoAndStop(2);
        s.trace('after goto');
      }),
    ]);
    t.player.dispatchClick(5, 5);
    expect(t.lines).toEqual(['after goto', 'frame 2']);
    expect((t.player.root as MovieClip).currentFrame).toBe(2);
  });
});

describe('timers', () => {
  it('setInterval fires from the Player clock with `this` = the object of the method form; clearInterval stops it', () => {
    const t = run(sceneOf(sprite([[]]), {}, 10), [
      frameUnit('f1', 'root', 1, (self, s, rt) => {
        s.o = { name: 'o', tick: rt.fn(self, s, function (this: any, x: any) {
          s.trace(`${this.name} ${x}`);
        }) };
        s.id = s.setInterval(s.o, 'tick', 150, 'arg');
      }),
    ]);
    t.step(4);
    expect(t.lines).toEqual(['o arg', 'o arg']);
    t.engine.global['clearInterval'](t.engine.root.obj['id']);
    t.step(4);
    expect(t.lines).toEqual(['o arg', 'o arg']);
  });
});

describe('for..in order (rt.keys)', () => {
  it('visits the newest own name first and the inherited names before the own ones (prototype_enumerate)', () => {
    const t = run(sceneOf(sprite([[]])), [
      frameUnit('f1', 'root', 1, (self, s, rt) => {
        const a: any = { c: 33, b: 22, a: 11 };
        a.addProperty('d', rt.fn(self, s, () => 44), null);
        const b: any = Object.create(a);
        b.c = 55;
        b.e = 66;
        s.trace(rt.keys(b).join(' '));
      }),
    ]);
    expect(t.lines).toEqual(['d a b e c']);
  });
});

describe('delete results', () => {
  it('deleting a name that is not there gives false, on an object and through the scope (object_properties, delete2)', () => {
    const t = run(sceneOf(sprite([[]])), [
      frameUnit('f1', 'root', 1, (_self, s, rt) => {
        const o: any = { a: 1 };
        s.b = 2;
        s.trace([rt.del(o, 'a'), rt.del(o, 'a'), rt.del(o, 'x'), rt.del(s, 'b'), rt.del(s, 'b')].join(','));
      }),
    ]);
    expect(t.lines).toEqual(['true,false,false,true,false']);
  });
});

describe('Array constructor', () => {
  it('Array(n) makes n slots; a length JavaScript cannot hold gives an empty array, not an error (global_array)', () => {
    const t = run(sceneOf(sprite([[]])), [
      frameUnit('f1', 'root', 1, (_self, s) => {
        s.trace(s.Array(3).length);
        s.trace(s.Array(-1).length);
        s.trace(s.Array(1.5).length);
        s.trace(s.Array('a', 'b').length);
      }),
    ]);
    expect(t.lines).toEqual(['3', '0', '0', '2']);
  });
});

describe('uncaught exceptions (uncaught_exception, uncaught_exception_bubbled)', () => {
  it('an AVM1 throw nobody catches is written to the trace; a JavaScript Error is only reported', () => {
    const t = run(sceneOf(sprite([[]])), [
      frameUnit('f1', 'root', 1, () => {
        throw 'Oh no!';
      }),
    ]);
    expect(t.lines).toEqual(['Warning: Uncaught exception, Oh no!']);
    const u = run(sceneOf(sprite([[]])), [
      frameUnit('f1', 'root', 1, () => {
        throw new TypeError('internal');
      }),
    ]);
    expect(u.lines).toEqual([]);
  });
});

describe('createEmptyMovieClip depth (create_empty_movie_clip)', () => {
  it('reads the depth as a 32-bit integer: 4294967296 is depth 0 and replaces the clip there', () => {
    const t = run(sceneOf(sprite([[]])), [
      frameUnit('f1', 'root', 1, (self, s) => {
        const a = self.createEmptyMovieClip('a', 0);
        const b = self.createEmptyMovieClip('b', 4294967296);
        s.trace(String(b.getDepth()));
        s.trace(String(s.a === a));
      }),
    ]);
    expect(t.lines).toEqual(['0', 'false']);
  });
});


describe('root load event (root_onload)', () => {
  it('an onLoad that frame 1 sets on the root runs after that frame', () => {
    const t = run(sceneOf(sprite([[]])), [
      frameUnit('f1', 'root', 1, (self, s, rt) => {
        self.onLoad = rt.fn(self, s, () => s.trace('root onLoad'));
        s.trace('frame 1');
      }),
    ]);
    expect(t.lines).toEqual(['frame 1', 'root onLoad']);
  });
});

describe('trace of a carriage return (trace)', () => {
  it('a carriage return ends a line as a newline does', () => {
    const t = run(sceneOf(sprite([[]])), [
      frameUnit('f1', 'root', 1, (_self, s) => {
        s.trace('a\rb');
        s.trace('c\r\nd');
      }),
    ]);
    // Each trace call's text, with its carriage returns turned into newlines (the runner splits lines on newlines).
    expect(t.lines).toEqual(['a\nb', 'c\n\nd']);
  });
});

describe('global functions called with no argument (swf5_global_funcs, is_finite_swf6)', () => {
  it('isNaN() is true, isFinite() is false, Boolean() is undefined', () => {
    const t = run(sceneOf(sprite([[]])), [
      frameUnit('f1', 'root', 1, (_self, s) => {
        s.trace(String([s.isNaN(), s.isFinite(), s.Boolean(), s.isFinite(5), s.Boolean(1)].join(',')));
      }),
    ]);
    expect(t.lines).toEqual(['true,false,,true,true']);
  });
});

describe('rt.tellTarget (tell_target, tell_target_invalid, tell_target_invalid_swf6)', () => {
  it('resolves a clip, a path, "" (the clip itself) and a target not found (the root)', () => {
    const scene = sceneOf(sprite([[entry(1, 2, 'kid')]]), { '2': sprite([[]]) });
    const t = run(scene, [
      frameUnit('f1', 'root', 1, (self, s, rt) => {
        self.kid.v = 'kid';
        s.v = 'root';
        const k = rt.tellTarget(s, 'kid');
        s.trace(k.v);
        s.trace(rt.tellTarget(k, '').v);
        s.trace(rt.tellTarget(s, 'nothing').v);
        s.trace(rt.tellTarget(s, self.kid).v);
        k.w = 1;
        s.trace(self.kid.w);
      }),
    ]);
    expect(t.lines).toEqual(['kid', 'kid', 'root', 'kid', '1']);
  });
});

describe('Sound (silent)', () => {
  it('a started sound is over on the next frame and runs onSoundComplete once; a stopped or empty one does not', () => {
    const t = run(sceneOf(sprite([[], [], [], []])), [
      frameUnit('f1', 'root', 1, (self, s, rt) => {
        s.a = rt.construct(s.Sound, [self]);
        s.a.attachSound('voice');
        s.a.onSoundComplete = () => s.trace(`a complete at ${self._currentframe}`);
        s.a.setVolume(85);
        s.trace(`${s.a.getVolume()},${s.a.position},${s.a.duration}`);
        s.a.start(0, 1);
        s.b = rt.construct(s.Sound, []);
        s.b.attachSound('jingle');
        s.b.onSoundComplete = () => s.trace('b complete');
        s.b.start();
        s.b.stop();
        s.c = rt.construct(s.Sound, []);
        s.c.onSoundComplete = () => s.trace('c complete');
        s.c.start();
      }),
    ]);
    expect(t.lines).toEqual(['85,0,0']);
    t.step();
    expect(t.lines).toEqual(['85,0,0']);
    t.step();
    expect(t.lines).toEqual(['85,0,0', 'a complete at 3']);
    t.step();
    expect(t.lines).toEqual(['85,0,0', 'a complete at 3']);
    expect(t.limits()).toContain('avm1-sound-silent');
  });
});

describe('getBytesLoaded and getBytesTotal (get_bytes_total)', () => {
  it('the root gives the file length the project was started with; a child clip, and a start without one, give 1', () => {
    const scene = sceneOf(sprite([[entry(1, 2, 'kid')]]), { '2': sprite([[]]) });
    const script = frameUnit('f1', 'root', 1, (self, s) => {
      s.trace(`${s.getBytesLoaded()},${s.getBytesTotal()},${self.getBytesTotal()},${s._root.getBytesLoaded()}`);
      s.trace(`${self.kid.getBytesLoaded()},${self.kid.getBytesTotal()}`);
      // The usual loading screen: wait until everything is loaded and it is more than a few bytes.
      s.trace(s.getBytesLoaded() === s.getBytesTotal() && s.getBytesLoaded() > 500);
    });
    setAvm1FileLengthForNextStart(2068563);
    expect(run(scene, [script]).lines).toEqual(['2068563,2068563,2068563,2068563', '1,1', 'true']);
    current?.done();
    expect(run(scene, [script]).lines).toEqual(['1,1,1,1', '1,1', 'false']);
  });
});

describe('rt.targetAction and rt.timelineCall run the built-in action', () => {
  it('a child clip named play, stop or gotoAndStop does not take a bare timeline call', () => {
    // A start button is often an instance named "play": `play();` on its timeline is still the Play action.
    const scene = sceneOf(sprite([[entry(1, 2, 'play'), entry(2, 2, 'stop'), entry(3, 2, 'gotoAndStop')], [], []]), { '2': sprite([[]]) });
    const t = run(scene, [
      frameUnit('f1', 'root', 1, (self, s, rt) => {
        rt.targetAction(s, 'stop');
        s.trace(typeof s.play);
        rt.targetAction(s, 'gotoAndStop', 3);
        s.trace(self._currentframe);
        rt.timelineCall(s, 'gotoAndStop', 1 + 1);
        s.trace(self._currentframe);
      }),
    ]);
    expect(t.errors).toEqual([]);
    expect(t.lines).toEqual(['object', '3', '2']);
  });
});

describe('AsBroadcaster.initialize', () => {
  it('makes a class a broadcaster: the lazy static addListener that calls itself after initialize ends', () => {
    const t = run(sceneOf(sprite([[]])), [
      frameUnit('f1', 'root', 1, (_self, s, rt) => {
        const C: any = rt.fn(_self, s, function () {});
        C.addListener = rt.fn(_self, s, function (l: unknown) {
          s.AsBroadcaster.initialize(C);
          return C.addListener(l);
        });
        const listener = { onPing: (n: number) => s.trace(`ping ${n}`) };
        s.trace(C.addListener(listener));
        C.broadcastMessage('onPing', 3);
        s.trace(C._listeners.length);
      }),
    ]);
    expect(t.errors).toEqual([]);
    expect(t.lines).toEqual(['true', 'ping 3', '1']);
  });
  it('a broadcaster whose _listeners was deleted throws nothing: add keeps nothing, remove and broadcast give false', () => {
    const t = run(sceneOf(sprite([[]])), [
      frameUnit('f1', 'root', 1, (_self, s, rt) => {
        const o = rt.construct(s.Object, []);
        s.AsBroadcaster.initialize(o);
        rt.del(o, '_listeners');
        s.trace(o.addListener({}));
        s.trace(o.removeListener({}));
        s.trace(o.broadcastMessage('onX'));
      }),
    ]);
    expect(t.errors).toEqual([]);
    expect(t.lines).toEqual(['true', 'false', 'false']);
  });
});

describe('rt.callPath', () => {
  it('calls the function of the clip a path string names: ../:play plays the parent, /kid:f calls a function of a clip', () => {
    const scene = sceneOf(sprite([[entry(1, 2, 'kid')], [entry(1, 2, 'kid')], [entry(1, 2, 'kid')]]), { '2': sprite([[], [], []]) });
    const t = run(scene, [
      frameUnit('f1', 'root', 1, (self, s, rt) => {
        s.stop();
        self.kid.stop();
        self.kid.f = (a: number) => a * 2;
      }),
      frameUnit('k1', 2, 1, (_self, s, rt) => {
        if (s._parent._currentframe === 1) return;
      }),
    ]);
    const kidScope = (t.engine.recordOf((t.player.root as any)._children[0]) as any).scope;
    t.engine.rt.callPath(kidScope, '../:play');
    t.step();
    expect((t.player.root as any).currentFrame).toBe(2);
    expect(t.engine.rt.callPath(kidScope, '/kid:f', 21)).toBe(42);
    expect(t.engine.rt.callPath(kidScope, '/nothing:f', 1)).toBeUndefined();
  });
});

describe('rt.targetAction inside with', () => {
  it('a timeline call in `with (clip)` moves that clip, not the timeline the script is on (CallFunction in the bytecode)', () => {
    const scene = sceneOf(sprite([[entry(1, 2, 'notes')], [entry(1, 2, 'notes')], [entry(1, 2, 'notes')]]), { '2': sprite([[], [], []]) });
    const t = run(scene, [
      frameUnit('f1', 'root', 1, (self, s, rt) => {
        s.stop();
        self.notes.stop();
        rt.targetAction(rt.withScope(s, self.notes), 'gotoAndStop', 3);
        s.trace(`${self._currentframe},${self.notes._currentframe}`);
        // A with object without the method passes the call on to the timeline.
        rt.targetAction(rt.withScope(s, rt.construct(s.Object, [])), 'gotoAndStop', 2);
        s.trace(`${self._currentframe},${self.notes._currentframe}`);
      }),
    ]);
    expect(t.lines).toEqual(['1,3', '2,3']);
  });
});

describe('rt.targetAction (tell_target_invalid)', () => {
  it('acts on a target that was found and does nothing, the root included, for one that was not', () => {
    const scene = sceneOf(sprite([[entry(1, 2, 'kid')], [entry(1, 2, 'kid')], [entry(1, 2, 'kid')]]), { '2': sprite([[], [], []]) });
    const t = run(scene, [
      frameUnit('f1', 'root', 1, (self, s, rt) => {
        s.stop();
        self.kid.stop();
        rt.targetAction(rt.tellTarget(s, 'kid'), 'gotoAndStop', 3);
        s.trace(`${self._currentframe},${self.kid._currentframe}`);
        // Not found: GotoFrame has no clip. The root stays where it is.
        rt.targetAction(rt.tellTarget(s, '/map'), 'gotoAndStop', 3);
        rt.targetAction(rt.tellTarget(s, '/map'), 'play');
        s.trace(`${self._currentframe},${self.kid._currentframe}`);
        // A computed frame is GotoFrame2, a plain call through the scope: it moves the root.
        rt.tellTarget(s, '/map').gotoAndStop(2);
        s.trace(`${self._currentframe}`);
      }),
    ]);
    expect(t.lines).toEqual(['1,3', '1,3', '2']);
  });
});

describe('rt.evalPath and rt.setPath (computed eval and set)', () => {
  it('reads dotted names from the scope, slash paths with a variable, a clip itself and a local by name', () => {
    const scene = sceneOf(sprite([[entry(1, 2, 'kid')]]), { '2': sprite([[]]) });
    const t = run(scene, [
      frameUnit('f1', 'root', 1, (self, s, rt) => {
        s.bb1 = 'one';
        self.kid.v = 'kid v';
        self.kid.o = { deep: 'deep' };
        const i = 1;
        s.trace(rt.evalPath(s, 'bb' + i));
        s.trace(rt.evalPath(s, 'kid.v'));
        s.trace(rt.evalPath(s, '_root.kid.o.deep'));
        s.trace(rt.evalPath(s, '/kid:v'));
        s.trace(rt.evalPath(s, '/kid') === self.kid);
        s.trace(rt.evalPath(s, self.kid) === self.kid);
        s.trace(rt.evalPath(s, 'c.deep', { c: () => self.kid.o }));
        s.trace(rt.evalPath(s, 'nothing.at.all'));
        s.trace(rt.evalPath(s, '/nowhere:v'));
      }),
    ]);
    expect(t.lines).toEqual(['one', 'kid v', 'deep', 'kid v', 'true', 'true', 'deep', 'undefined', 'undefined']);
  });
  it('writes a plain name on the timeline, a dotted name on the object and a slash path on the clip', () => {
    const scene = sceneOf(sprite([[entry(1, 2, 'kid')]]), { '2': sprite([[]]) });
    const t = run(scene, [
      frameUnit('f1', 'root', 1, (self, s, rt) => {
        s.trace(rt.setPath(s, 'n' + 1, 5));
        rt.setPath(s, 'kid.w', 6);
        rt.setPath(s, '/kid:z', 7);
        rt.setPath(s, '/nowhere:z', 8);
        s.trace(`${self.n1},${self.kid.w},${self.kid.z}`);
      }),
    ]);
    expect(t.lines).toEqual(['5', '5,6,7']);
  });
});

describe('Math (math_min_max, math_swf6, math_swf7)', () => {
  it('converts arguments the AVM1 way, a missing one is NaN, and min/max/pow have their edge values', () => {
    const t = run(sceneOf(sprite([[]])), [
      frameUnit('f1', 'root', 1, (_self, s) => {
        const M = s.Math;
        s.trace([M.abs(null), M.abs(), M.min(1), M.min(), M.max(), M.pow(true), M.round(-12.5), M.floor('12.5')].join(','));
        const order: string[] = [];
        const o = (n: number): object => ({ valueOf: () => (order.push(String(n)), n) });
        M.round(o(3), o(2), o(1));
        s.trace(order.join(','));
      }),
    ]);
    expect(t.lines).toEqual(['NaN,NaN,NaN,Infinity,-Infinity,1,-12,12', '3,2']);
  });
});

describe('__proto__ set to undefined (equals2_swf7)', () => {
  it('leaves a plain object with no prototype; it then equals undefined', () => {
    const t = run(sceneOf(sprite([[]])), [
      frameUnit('f1', 'root', 1, (_self, s, rt) => {
        const a: any = {};
        rt.set(a, '__proto__', undefined);
        s.trace(String(rt.eq(a, undefined)));
        s.trace(String(Object.getPrototypeOf(a)));
      }),
    ]);
    expect(t.lines).toEqual(['true', 'null']);
  });
});

describe('rt.strictEq (strictly_equals)', () => {
  it("is JavaScript's === except that two NaN numbers are equal", () => {
    const t = run(sceneOf(sprite([[]])), [
      frameUnit('f1', 'root', 1, (_self, s, rt) => {
        s.trace([rt.strictEq(NaN, NaN), rt.strictEq(1, '1'), rt.strictEq(null, undefined), rt.strictEq('a', 'a')].join(','));
      }),
    ]);
    expect(t.lines).toEqual(['true,false,false,true']);
  });
});
