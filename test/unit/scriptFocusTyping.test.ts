// stage.focus = field from a script gives the field the typing; maxChars and restrict limit what is typed.
import { describe, expect, it } from 'vitest';
import { ManualClock } from '../../template/runtime/clock';
import { allowedBy } from '../../template/runtime/textInput';
import { Sprite } from '../../template/shim/Sprite';
import { TextField } from '../../template/shim/TextField';
import { playerOn } from '../support/playerOn';

function inputOn(player: ReturnType<typeof playerOn>): TextField {
  const f = new TextField();
  f.type = 'input';
  player.stage.addChild(f);
  return f;
}

describe('stage.focus and typing', () => {
  it('an input field given the focus by script takes the typing, with no mouse press', () => {
    const player = playerOn(new ManualClock());
    const f = inputOn(player);
    expect(player.textInput.focused).toBeNull();
    player.stage.focus = f;
    expect(player.textInput.focused).toBe(f);
    expect(f._caret).toBe(true);
    player.textInput.type('Jack');
    expect(f.text).toBe('Jack');
  });

  it('focus on something else, or null, takes the typing away', () => {
    const player = playerOn(new ManualClock());
    const f = inputOn(player);
    const other = new Sprite();
    player.stage.addChild(other);
    player.stage.focus = f;
    player.stage.focus = other;
    expect(player.textInput.focused).toBeNull();
    expect(f._caret).toBe(false);
    player.stage.focus = f;
    player.stage.focus = null;
    player.textInput.type('x');
    expect(f.text).toBe('');
  });

  it('a field that is not an input field does not take the typing', () => {
    const player = playerOn(new ManualClock());
    const f = new TextField();
    player.stage.addChild(f);
    player.stage.focus = f;
    expect(player.textInput.focused).toBeNull();
    expect(player.stage.focus).toBe(f);
  });
});

describe('maxChars and restrict while typing', () => {
  it('maxChars cuts what is typed; 0 is no limit', () => {
    const player = playerOn(new ManualClock());
    const f = inputOn(player);
    player.stage.focus = f;
    f.maxChars = 5;
    player.textInput.type('abc');
    player.textInput.type('defgh');
    expect(f.text).toBe('abcde');
    player.textInput.type('z');
    expect(f.text).toBe('abcde');
    f.maxChars = 0;
    player.textInput.type('fgh');
    expect(f.text).toBe('abcdefgh');
  });

  it('restrict drops the characters it does not allow', () => {
    const player = playerOn(new ManualClock());
    const f = inputOn(player);
    player.stage.focus = f;
    f.restrict = 'A-Za-z ';
    player.textInput.type('J4ck 5m1th!');
    expect(f.text).toBe('Jck mth');
  });

  it('allowedBy follows the restrict rules', () => {
    expect(allowedBy(null, 'x')).toBe(true);
    expect(allowedBy('', 'x')).toBe(false);
    expect([allowedBy('a-c', 'b'), allowedBy('a-c', 'd')]).toEqual([true, false]);
    expect([allowedBy('^a-c', 'b'), allowedBy('^a-c', 'z')]).toEqual([false, true]);
    expect([allowedBy('A-Z^Q', 'Q'), allowedBy('A-Z^Q', 'R')]).toEqual([false, true]);
    expect([allowedBy('a-z^m-p^n', 'n'), allowedBy('a-z^m-p^n', 'm')]).toEqual([true, false]);
    expect([allowedBy('\\-\\^', '-'), allowedBy('\\-\\^', '^'), allowedBy('\\-\\^', 'a')]).toEqual([true, true, false]);
  });
});
