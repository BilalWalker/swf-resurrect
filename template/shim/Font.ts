import { namedLimit } from './errorSink';

/** flash.text.FontStyle: the values of `Font.fontStyle`. */
export class FontStyle {
  static readonly REGULAR = 'regular';
  static readonly BOLD = 'bold';
  static readonly ITALIC = 'italic';
  static readonly BOLD_ITALIC = 'boldItalic';
}

/** flash.text.FontType: the values of `Font.fontType`. */
export class FontType {
  static readonly EMBEDDED = 'embedded';
  static readonly EMBEDDED_CFF = 'embeddedCFF';
  static readonly DEVICE = 'device';
}

type FontClass = new () => Font;
const registered: FontClass[] = [];

/**
 * flash.text.Font: the base class of the font classes a SWF exports (`class ScoreFont extends Font`), so that they
 * compile, can be made with `new` and can be given to `Font.registerFont`.
 *
 * What it does not know: which embedded font a class stands for. The link between an exported font class and its
 * DefineFont tag is not read, so `fontName` answers with the name of the class (Named_Limit `font-name-from-class`,
 * on the first read), `fontStyle` with "regular" and `hasGlyphs` with true for any string. Text is drawn by the
 * browser in any case (see TextField).
 */
export class Font {
  /** The name of the font class; not the name of the embedded font (see the class comment). */
  get fontName(): string {
    const name = this.constructor.name;
    namedLimit('font-name-from-class', `Font.fontName answers with the class name "${name}": the embedded font of a font class is not read`);
    return name;
  }
  get fontStyle(): string {
    return FontStyle.REGULAR;
  }
  get fontType(): string {
    return FontType.EMBEDDED;
  }
  /** True for every string: the glyphs of the embedded font are not read. */
  hasGlyphs(_str: string): boolean {
    return true;
  }
  /** Keeps the class, once, for `enumerateFonts`. Anything that is not a class is ignored. */
  static registerFont(font: unknown): void {
    if (typeof font !== 'function') return;
    if (!registered.includes(font as FontClass)) registered.push(font as FontClass);
  }
  /**
   * One instance of each class given to `registerFont`, in that order. The embedded fonts of the SWF that were never
   * registered, and the device fonts asked for with `true`, are not listed (Named_Limit `font-enumerate-registered-only`).
   */
  static enumerateFonts(enumerateDeviceFonts = false): Font[] {
    namedLimit(
      'font-enumerate-registered-only',
      `Font.enumerateFonts(${enumerateDeviceFonts}) lists only the classes given to Font.registerFont: embedded fonts are not read and device fonts are not listed`,
    );
    return registered.map((F) => new F());
  }
}

/** Internal: forgets the registered font classes (tests, and a Player that starts again). */
export function resetRegisteredFonts(): void {
  registered.length = 0;
}
