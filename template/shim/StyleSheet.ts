import { registerClassName } from './classNames';
import { EventDispatcher } from './events';
import { TextFormat } from './TextFormat';

/** A style: property names in camel case (`fontSize`), values as the strings of the CSS text. */
export type StyleObject = Record<string, unknown>;

const OPEN = String.fromCharCode(123);
const CLOSE = String.fromCharCode(125);

/** `font-size` to `fontSize`. */
function camelCase(name: string): string {
  return name.replace(/-+([a-zA-Z0-9])/g, (_m, c: string) => c.toUpperCase());
}

/** The text with every CSS comment taken out; a comment that never ends takes the rest. */
function withoutComments(text: string): string {
  let out = '';
  let at = 0;
  for (;;) {
    const start = text.indexOf('/' + '*', at);
    if (start < 0) return out + text.slice(at);
    out += text.slice(at, start);
    const end = text.indexOf('*' + '/', start + 2);
    if (end < 0) return out;
    at = end + 2;
  }
}

/** The number at the start of a CSS value ("12", "12px", "12pt"), or null. */
function leadingNumber(value: unknown): number | null {
  const n = parseFloat(String(value));
  return Number.isFinite(n) ? n : null;
}

/**
 * flash.text.StyleSheet: named styles, set one by one or read from CSS text. Without this class a translated
 * `new StyleSheet()` reached the browser's own StyleSheet, which cannot be constructed ("Illegal constructor").
 *
 * The styles are kept and can be read back; `transform` makes a TextFormat from one. A TextField that is given the
 * sheet does not draw with it: its htmlText is shown as plain text (Named_Limit `textfield-styleSheet-not-applied`,
 * raised by TextField).
 *
 * `parseCSS` reads the simple form Flash documents: `selector { property: value; ... }`, several selectors separated
 * by commas, comments between rules. Selector names are lower-cased, as Flash does. Text that has no such rule adds
 * nothing. Behaviour from the AS3 language reference as remembered; not measured against Flash.
 */
export class StyleSheet extends EventDispatcher {
  private readonly styles = new Map<string, StyleObject>();

  /** The names of the styles, in the order they were first set. */
  get styleNames(): string[] {
    return [...this.styles.keys()];
  }
  /** A copy of the style, or an empty object when there is none of that name. */
  getStyle(styleName: string): StyleObject {
    return { ...(this.styles.get(String(styleName).toLowerCase()) ?? {}) };
  }
  /** Stores a copy of `styleObject` under the name; null removes the style. */
  setStyle(styleName: string, styleObject: StyleObject | null): void {
    const key = String(styleName).toLowerCase();
    if (styleObject == null) this.styles.delete(key);
    else this.styles.set(key, { ...styleObject });
  }
  clear(): void {
    this.styles.clear();
  }
  /** Adds the rules of the CSS text to the sheet; a rule for a name that exists replaces that style. */
  parseCSS(cssText: string | null): void {
    const text = withoutComments(String(cssText ?? ''));
    // Rule by rule: the text up to an opening brace is the selector list, the text up to the closing one the body.
    let at = 0;
    for (;;) {
      const open = text.indexOf(OPEN, at);
      const close = open < 0 ? -1 : text.indexOf(CLOSE, open + 1);
      if (close < 0) break;
      const style: StyleObject = {};
      for (const declaration of text.slice(open + 1, close).split(';')) {
        const colon = declaration.indexOf(':');
        if (colon < 0) continue;
        const name = declaration.slice(0, colon).trim();
        if (name === '') continue;
        style[camelCase(name)] = declaration.slice(colon + 1).trim();
      }
      for (const selector of text.slice(at, open).split(',')) {
        const name = selector.trim().toLowerCase();
        if (name !== '') this.styles.set(name, { ...style });
      }
      at = close + 1;
    }
  }
  /**
   * A TextFormat from a style object: color (#RRGGBB), fontFamily, fontSize, fontWeight "bold", fontStyle "italic",
   * textDecoration "underline", textAlign, marginLeft, marginRight, textIndent, leading, letterSpacing, kerning.
   * A property that is absent or cannot be read leaves the format's value null.
   */
  transform(formatObject: StyleObject | null): TextFormat {
    const f = new TextFormat();
    if (formatObject == null) return f;
    const o = formatObject;
    if (typeof o.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(o.color.trim())) f.color = parseInt(o.color.trim().slice(1), 16);
    if (o.fontFamily != null) f.font = String(o.fontFamily);
    if (o.fontSize != null) f.size = leadingNumber(o.fontSize);
    if (o.fontWeight != null) f.bold = String(o.fontWeight) === 'bold';
    if (o.fontStyle != null) f.italic = String(o.fontStyle) === 'italic';
    if (o.textDecoration != null) f.underline = String(o.textDecoration) === 'underline';
    if (o.textAlign != null) f.align = String(o.textAlign);
    if (o.marginLeft != null) f.leftMargin = leadingNumber(o.marginLeft);
    if (o.marginRight != null) f.rightMargin = leadingNumber(o.marginRight);
    if (o.textIndent != null) f.indent = leadingNumber(o.textIndent);
    if (o.leading != null) f.leading = leadingNumber(o.leading);
    if (o.letterSpacing != null) f.letterSpacing = leadingNumber(o.letterSpacing);
    if (o.kerning != null) f.kerning = String(o.kerning) === 'true';
    return f;
  }
}
registerClassName(StyleSheet, 'StyleSheet');
