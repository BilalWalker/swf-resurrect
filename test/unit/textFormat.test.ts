import { describe, expect, it } from 'vitest';
import { takeNamedLimits } from '../../template/shim/errorSink';
import { GradientType, Graphics, InterpolationMethod, SpreadMethod } from '../../template/shim/Graphics';
import { TextField } from '../../template/shim/TextField';
import { TextFormat, TextFormatAlign } from '../../template/shim/TextFormat';

describe('TextFormat', () => {
  it('starts with every property null, or takes them in the Flash order', () => {
    const f = new TextFormat();
    expect([f.font, f.size, f.color, f.bold, f.align, f.leading, f.letterSpacing]).toEqual([null, null, null, null, null, null, null]);
    const g = new TextFormat('Arial', 20, 0xff0000, true, false, null, null, null, TextFormatAlign.CENTER);
    expect([g.font, g.size, g.color, g.bold, g.italic, g.align]).toEqual(['Arial', 20, 0xff0000, true, false, 'center']);
  });
});

describe('TextField formats', () => {
  it('defaultTextFormat applies font, size, color and align to the field', () => {
    const t = new TextField();
    t.defaultTextFormat = new TextFormat('Arial', 20, 0x00ff00, true, null, null, null, null, TextFormatAlign.RIGHT);
    expect([t._font, t._size, t.textColor, t._align]).toEqual(['Arial', 20, 0x00ff00, 'right']);
    const back = t.defaultTextFormat;
    expect([back.font, back.size, back.color, back.align, back.bold]).toEqual(['Arial', 20, 0x00ff00, 'right', true]);
  });
  it('a format changes only what is not null', () => {
    const t = new TextField();
    t.defaultTextFormat = new TextFormat('Arial', 20, 0x00ff00);
    t.setTextFormat(new TextFormat(null, 30));
    expect([t._font, t._size, t.textColor]).toEqual(['Arial', 30, 0x00ff00]);
    expect(t.getTextFormat().size).toBe(30);
  });
  it('a field made by script reads the device font and its defaults', () => {
    const f = new TextField().defaultTextFormat;
    expect([f.font, f.size, f.color, f.align]).toEqual(['Times New Roman', 12, 0, 'left']);
  });
  it('a format for a part of the text is applied to all of it, and named', () => {
    takeNamedLimits();
    const t = new TextField();
    t.text = 'hello world';
    t.setTextFormat(new TextFormat(null, 18), 0, 11);
    expect(takeNamedLimits().map((l) => l.id)).not.toContain('setTextFormat-range');
    t.setTextFormat(new TextFormat(null, 24), 0, 5);
    expect(t._size).toBe(24);
    expect(takeNamedLimits().map((l) => l.id)).toContain('setTextFormat-range');
  });
});

describe('TextField members for a field made by script', () => {
  it('textHeight, numLines, length and appendText follow the text', () => {
    const t = new TextField();
    expect([t.textHeight, t.length, t.numLines]).toEqual([0, 0, 1]);
    t.text = 'one\ntwo';
    t.appendText('!');
    expect([t.text, t.length, t.numLines]).toEqual(['one\ntwo!', 8, 2]);
    expect(t.textHeight).toBeCloseTo(2 * 12 * 1.2, 10);
  });
  it('htmlText is shown without its tags, and named', () => {
    takeNamedLimits();
    const t = new TextField();
    t.htmlText = '<p><b>Score</b> &amp; <font color="#ff0000">time</font></p><br/>next';
    expect(t.text).toBe('Score & time\n\nnext');
    expect(t.htmlText).toContain('<b>Score</b>');
    expect(takeNamedLimits().map((l) => l.id)).toContain('textfield-htmlText-plain');
    t.text = 'plain';
    expect(t.htmlText).toBe('plain');
  });
  it('multiline, wordWrap and type read and set the field; the stored ones are kept', () => {
    const t = new TextField();
    expect([t.multiline, t.wordWrap, t.type, t.autoSize, t.embedFonts, t.border]).toEqual([false, false, 'dynamic', 'none', false, false]);
    t.multiline = true;
    t.wordWrap = true;
    t.type = 'input';
    takeNamedLimits();
    t.autoSize = 'left';
    expect(takeNamedLimits().map((l) => l.id)).toContain('textfield-autoSize-stored');
    expect([t._multiline, t._wordWrap, t._input, t.type, t.autoSize]).toEqual([true, true, true, 'input', 'left']);
  });
});

describe('Graphics.beginGradientFill', () => {
  it('draws one colour, the first of the gradient, and says so', () => {
    takeNamedLimits();
    const g = new Graphics();
    g.beginGradientFill(GradientType.LINEAR, [0x112233, 0xffffff], [1, 1], [0, 255], null, SpreadMethod.PAD, InterpolationMethod.RGB);
    g.drawRect(0, 0, 10, 10);
    g.endFill();
    expect(g._prims[0]).toEqual({ k: 'beginFill', color: 0x112233 });
    expect(takeNamedLimits().map((l) => l.id)).toContain('gradient-fill-solid');
    expect([GradientType.RADIAL, SpreadMethod.REFLECT, InterpolationMethod.LINEAR_RGB]).toEqual(['radial', 'reflect', 'linearRGB']);
  });
});
