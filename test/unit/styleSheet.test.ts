import { describe, expect, it } from 'vitest';
import { EventDispatcher, StyleSheet, TextField, TextFormat } from '../../template/shim';
import { takeNamedLimits } from '../../template/shim/errorSink';

describe('StyleSheet', () => {
  it('is the Shim class, not the one of the browser, and can be made', () => {
    const s = new StyleSheet();
    expect(s).toBeInstanceOf(EventDispatcher);
    expect(s.styleNames).toEqual([]);
    expect(s.getStyle('.none')).toEqual({});
  });
  it('parseCSS reads rules: camel-case properties, lower-case names, several selectors, comments', () => {
    const s = new StyleSheet();
    s.parseCSS('a{text-decoration: underline;}\n/* labels */\n.uiLabel, .uiInfo {color: #000000;font-family: Arial;font-size: 12;margin-left: 2}\n');
    expect(s.styleNames).toEqual(['a', '.uilabel', '.uiinfo']);
    expect(s.getStyle('a')).toEqual({ textDecoration: 'underline' });
    expect(s.getStyle('.uiLabel')).toEqual({ color: '#000000', fontFamily: 'Arial', fontSize: '12', marginLeft: '2' });
    s.parseCSS('a{color: #ff0000}');
    expect(s.getStyle('a')).toEqual({ color: '#ff0000' });
    s.parseCSS('/* never ends .x{color: #000000}');
    s.parseCSS(null);
    s.parseCSS('no rule here');
    expect(s.styleNames).toHaveLength(3);
  });
  it('setStyle and getStyle copy; null removes; clear empties', () => {
    const s = new StyleSheet();
    const style = { fontSize: '14' };
    s.setStyle('.Big', style);
    style.fontSize = '99';
    expect(s.getStyle('.big')).toEqual({ fontSize: '14' });
    s.getStyle('.big').fontSize = '1';
    expect(s.getStyle('.big').fontSize).toBe('14');
    s.setStyle('.big', null);
    expect(s.styleNames).toEqual([]);
    s.setStyle('p', {});
    s.clear();
    expect(s.styleNames).toEqual([]);
  });
  it('transform makes a TextFormat from a style', () => {
    const s = new StyleSheet();
    s.parseCSS('.t{color: #ff8800;font-family: Arial;font-size: 14px;font-weight: bold;font-style: italic;text-decoration: underline;text-align: center;margin-left: 6;margin-right: 7;text-indent: 3}');
    const f = s.transform(s.getStyle('.t'));
    expect(f).toBeInstanceOf(TextFormat);
    expect([f.color, f.font, f.size, f.bold, f.italic, f.underline, f.align, f.leftMargin, f.rightMargin, f.indent]).toEqual([0xff8800, 'Arial', 14, true, true, true, 'center', 6, 7, 3]);
    const empty = s.transform(null);
    expect([empty.color, empty.font, empty.size, empty.bold]).toEqual([null, null, null, null]);
  });
  it('a TextField keeps the sheet and says it does not draw with it', () => {
    const t = new TextField();
    expect(t.styleSheet).toBeNull();
    takeNamedLimits();
    const s = new StyleSheet();
    t.styleSheet = s;
    expect(t.styleSheet).toBe(s);
    expect(takeNamedLimits().map((l) => l.id)).toEqual(['textfield-styleSheet-not-applied']);
    t.styleSheet = null;
    expect(t.styleSheet).toBeNull();
    expect(takeNamedLimits()).toEqual([]);
  });
});
