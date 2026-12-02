// AVM1 text fields placed from DefineEditText: name lookup, text, VARIABLE binding (both directions).
import { afterEach, describe, expect, it } from 'vitest';
import type { TextSymbol } from '../../template/runtime/scene';
import { plainOfHtml, splitVariable } from '../../template/avm1/textField';
import { TextField } from '../../template/shim/TextField';
import type { Sprite } from '../../template/shim/Sprite';
import { frameUnit, type HandUnit } from '../support/avm1RuntimeHarness';
import { entry, sceneOf, sprite, start, type Started } from '../support/avm1RuntimeScene';

let current: Started | null = null;
function run(...args: Parameters<typeof start>): Started {
  current = start(...args);
  return current;
}
afterEach(() => {
  current?.done();
  current = null;
});

const field = (text: string, more: Partial<TextSymbol> = {}): TextSymbol => ({
  type: 'text', box: { x: 0, y: 0, width: 80, height: 20 }, text, size: 12, color: 0, align: 'left', ...more,
});

describe('text field objects', () => {
  it('a named field is found like a child clip; its initial text reads as text', () => {
    // A clip "param" holds the input fields "max_x" and "max_y" (the shape of a real file's tuning values).
    const scene = sceneOf(sprite([[entry(1, 3, 'param')]]), {
      '3': sprite([[entry(1, 4, 'max_x'), entry(2, 5, 'max_y')]]),
      '4': field('6', { input: true }),
      '5': field('10', { input: true }),
    });
    const t = run(scene, [
      frameUnit('f1', 'root', 1, (_self, s) => {
        s.trace(s.param.max_x.text);
        s.trace(s.param.max_y.text * 2);
        s.trace(typeof s.param.max_x);
        s.trace(s.param.nothing);
      }),
    ]);
    expect(t.lines).toEqual(['6', '20', 'object', 'undefined']);
  });
  it('setting text changes what is drawn; display properties reach the TextField', () => {
    const scene = sceneOf(sprite([[entry(1, 4, 'score', 10, 20)]]), { '4': field('44444') });
    const t = run(scene, [
      frameUnit('f1', 'root', 1, (_self, s) => {
        s.score.text = 120;
        s.score._x = 30;
        s.trace(s.score.text);
        s.trace(s.score._y);
        s.trace(s.score._name);
        s.trace(s.score.length);
      }),
    ]);
    const tf = (t.player.root as Sprite)._children[0] as TextField;
    expect(tf).toBeInstanceOf(TextField);
    expect([tf.text, tf.x]).toEqual(['120', 30]);
    expect(t.lines).toEqual(['120', '20', 'score', '3']);
  });
  it('htmlText is kept as plain text and records a Named_Limit', () => {
    const scene = sceneOf(sprite([[entry(1, 4, 'msg')]]), { '4': field('') });
    const t = run(scene, [
      frameUnit('f1', 'root', 1, (_self, s) => {
        s.msg.htmlText = '<p><b>Hi</b> &amp; bye</p>';
        s.trace(s.msg.text);
      }),
    ]);
    expect(t.lines).toEqual(['Hi & bye']);
    expect(t.limits()).toContain('avm1-textfield:htmlText');
  });
});

describe('VARIABLE binding', () => {
  it('an undefined variable is created from the field text when the field is placed, before the frame script', () => {
    const scene = sceneOf(sprite([[entry(1, 4)], [entry(1, 4)]]), { '4': field('7', { variable: 'lives' }) });
    const t = run(scene, [
      frameUnit('f1', 'root', 1, (_self, s) => s.trace(s.lives)),
      frameUnit('f2', 'root', 2, (_self, s) => {
        s.trace(s.lives);
        s.stop();
      }),
    ]);
    t.step();
    expect(t.lines).toEqual(['7', '7']);
  });
  it('the field shows the variable, through a path, after every frame step', () => {
    const scene = sceneOf(sprite([[entry(1, 3, 'hud')], [entry(1, 3, 'hud')]]), {
      '3': sprite([[entry(1, 4)]]),
      '4': field('0', { variable: '_root.points' }),
    });
    const t = run(scene, [
      frameUnit('f1', 'root', 1, (_self, s) => {
        s.points = 250;
      }),
      frameUnit('f2', 'root', 2, (_self, s) => s.stop()),
    ]);
    const tf = ((t.player.root as Sprite)._children[0] as Sprite)._children[0] as TextField;
    t.step();
    expect(tf.text).toBe('250');
  });
  it('setting text writes the variable; slash and colon paths name the clip', () => {
    const scene = sceneOf(sprite([[entry(1, 4, 'name_txt')]]), { '4': field('', { variable: '/:playername', input: true }) });
    const t = run(scene, [
      frameUnit('f1', 'root', 1, (_self, s) => {
        s.name_txt.text = 'Ann';
        s.trace(s.playername);
        s.trace(s.name_txt.variable);
      }),
    ]);
    expect(t.lines).toEqual(['Ann', '/:playername']);
  });
  it('reading text of a bound field gives the variable at once', () => {
    const scene = sceneOf(sprite([[entry(1, 4, 'out')]]), { '4': field('x', { variable: 'v' }) });
    const t = run(scene, [
      frameUnit('f1', 'root', 1, (_self, s) => {
        s.v = 42;
        s.trace(s.out.text);
      }),
    ]);
    expect(t.lines).toEqual(['42']);
  });
});

describe('helpers', () => {
  it('splitVariable', () => {
    expect(splitVariable('a.b.c')).toEqual({ clip: 'a.b', name: 'c' });
    expect(splitVariable('/a/b:c')).toEqual({ clip: '/a/b', name: 'c' });
    expect(splitVariable('c')).toEqual({ clip: '', name: 'c' });
  });
  it('plainOfHtml', () => {
    expect(plainOfHtml('<p>a</p><p>b<br>c</p>')).toBe('a\rb\rc');
  });
});
