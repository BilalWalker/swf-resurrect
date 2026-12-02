import { beforeEach, describe, expect, it } from 'vitest';
import { Font, FontStyle, FontType } from '../../template/shim';
import { takeNamedLimits } from '../../template/shim/errorSink';
import { resetRegisteredFonts } from '../../template/shim/Font';

class ScoreFont extends Font {}
class FontMain000 extends Font {
  constructor() {
    super();
  }
}

describe('Font', () => {
  beforeEach(() => {
    resetRegisteredFonts();
    takeNamedLimits();
  });
  it('a font class can be made; fontName is the class name and says so once', () => {
    const f = new ScoreFont();
    expect(f).toBeInstanceOf(Font);
    expect([f.fontName, f.fontStyle, f.fontType, f.hasGlyphs('abc')]).toEqual(['ScoreFont', 'regular', 'embedded', true]);
    expect(new FontMain000().fontName).toBe('FontMain000');
    expect(takeNamedLimits().map((l) => l.id)).toEqual(['font-name-from-class']);
  });
  it('enumerateFonts lists one instance per registered class, in order, each class once', () => {
    expect(Font.enumerateFonts()).toEqual([]);
    Font.registerFont(ScoreFont);
    Font.registerFont(FontMain000);
    Font.registerFont(ScoreFont);
    Font.registerFont(null);
    const fonts = Font.enumerateFonts(true);
    expect(fonts.map((f) => f.constructor)).toEqual([ScoreFont, FontMain000]);
    expect(takeNamedLimits().map((l) => l.id)).toEqual(['font-enumerate-registered-only']);
  });
  it('FontStyle and FontType carry the Flash values', () => {
    expect([FontStyle.REGULAR, FontStyle.BOLD, FontStyle.ITALIC, FontStyle.BOLD_ITALIC]).toEqual(['regular', 'bold', 'italic', 'boldItalic']);
    expect([FontType.EMBEDDED, FontType.EMBEDDED_CFF, FontType.DEVICE]).toEqual(['embedded', 'embeddedCFF', 'device']);
  });
});
