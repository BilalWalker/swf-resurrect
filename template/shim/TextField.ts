import { registerClassName } from './classNames';
import { namedLimit } from './errorSink';
import { defaultInstanceName, defaultNamesAreSuppressed, takeInstanceNumber } from './internal';
import { InteractiveObject } from './InteractiveObject';
import { measureText } from './textMeasure';

/**
 * A one-line text label (as3-coverage task 16, Requirements 15.1 to 15.4, 15.7). `width` and `height` are the text box
 * and never change `scaleX` or `scaleY`. `textWidth` is measured in the `text` setter, so it is valid at once.
 * Not provided: `htmlText`, `autoSize`, `defaultTextFormat`, `multiline` (a script that uses one gets a type error that
 * names the member in the Translation_Report).
 */
import type { StyleSheet } from './StyleSheet';
import { TextFormat } from './TextFormat';

export class TextField extends InteractiveObject {
  /** Marker read by the Stage (it cannot import this file). */
  readonly _isTextField = true;
  selectable = true;
  /**
   * The layout of a text field placed from a DefineEditText (the Player sets it): the box origin in the field's own
   * coordinates, font size in px, alignment, font name, and the flags that change drawing. A field made by script keeps
   * these defaults (box at 0, 0; 12 px; left).
   */
  _box = { x: 0, y: 0 };
  _size = 12;
  _align: 'left' | 'right' | 'center' | 'justify' = 'left';
  _font = '';
  _multiline = false;
  _wordWrap = false;
  /** HTML text field: text set through the VARIABLE is shown without its tags. */
  _html = false;
  /** Drawn with a caret: the input field that has the typing focus. */
  _caret = false;
  /** An input field (DefineEditText without readOnly). */
  _input = false;
  /** The VARIABLE name of the field, '' when none. */
  _variable = '';
  private _text = '';
  private _textColor = 0x000000;
  private _textWidth = 0;
  private _htmlText: string | null = null;
  /** The properties of the last formats applied that the field does not draw (bold, italic, leading and so on). */
  private _format: Partial<TextFormat> = {};
  constructor() {
    super();
    this._intrinsicWidth = 100;
    this._intrinsicHeight = 100;
    if (!defaultNamesAreSuppressed()) this.name = defaultInstanceName(takeInstanceNumber());
    namedLimit('device-font-metrics', 'TextField text is drawn in the browser; device-font metrics differ from Flash and textWidth is measured in the browser');
  }
  get text(): string {
    return this._text;
  }
  set text(v: string) {
    this._text = String(v);
    this._htmlText = null;
    this._textWidth = measureText(this._text);
  }
  get textColor(): number {
    return this._textColor;
  }
  set textColor(v: number) {
    this._textColor = Number.isFinite(v) ? Math.trunc(v) & 0xffffff : 0;
  }
  /** Width of the text in pixels, without the 2 pixel gutter. */
  get textWidth(): number {
    return this._textWidth;
  }
  /** Height of the text in pixels: the lines (split at line ends only) times 1.2 of the font size. Chosen by us; not measured. */
  get textHeight(): number {
    return this._text === '' ? 0 : this.numLines * this._size * 1.2;
  }
  get length(): number {
    return this._text.length;
  }
  /** Lines as the text has line ends; a wrapped line counts once. */
  get numLines(): number {
    return this._text.split(/\r\n|\r|\n/).length;
  }
  appendText(newText: string): void {
    this.text = this._text + String(newText);
  }
  /** The text with simple markup. Setting it shows the text without its tags (`<br>` and `</p>` end a line); no tag is drawn. */
  get htmlText(): string {
    return this._htmlText ?? this._text;
  }
  set htmlText(v: string) {
    this._htmlText = String(v);
    namedLimit('textfield-htmlText-plain', 'TextField.htmlText is shown as plain text: its tags are removed and not drawn');
    const plain = this._htmlText
      .replace(/<br\s*\/?>|<\/p>/gi, '\n')
      .replace(/<[^>]*>/g, '')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/\n$/, '');
    this._text = plain;
    this._textWidth = measureText(plain);
  }
  get multiline(): boolean {
    return this._multiline;
  }
  set multiline(v: boolean) {
    this._multiline = Boolean(v);
  }
  get wordWrap(): boolean {
    return this._wordWrap;
  }
  set wordWrap(v: boolean) {
    this._wordWrap = Boolean(v);
  }
  /** "input" or "dynamic". */
  get type(): string {
    return this._input ? 'input' : 'dynamic';
  }
  set type(v: string) {
    this._input = v === 'input';
  }
  /** Kept and read back. The field does not change size with its text, and the Named_Limit `textfield-autoSize-stored` says so. */
  get autoSize(): string {
    return this._autoSize;
  }
  set autoSize(v: string) {
    this._autoSize = String(v);
    if (this._autoSize !== 'none') namedLimit('textfield-autoSize-stored', 'TextField.autoSize is stored: the field does not change size with its text');
  }
  private _autoSize = 'none';
  private _styleSheet: StyleSheet | null = null;
  /** Kept and read back. The field does not draw with it: htmlText is shown as plain text. */
  get styleSheet(): StyleSheet | null {
    return this._styleSheet;
  }
  set styleSheet(v: StyleSheet | null) {
    this._styleSheet = v ?? null;
    if (v != null) namedLimit('textfield-styleSheet-not-applied', 'TextField.styleSheet is stored: the field does not draw with its styles');
  }
  /** Kept and read back; none changes how the field is drawn or typed into. */
  embedFonts = false;
  border = false;
  borderColor = 0x000000;
  background = false;
  backgroundColor = 0xffffff;
  maxChars = 0;
  restrict: string | null = null;
  displayAsPassword = false;
  antiAliasType = 'normal';
  gridFitType = 'pixel';
  sharpness = 0;
  thickness = 0;
  condenseWhite = false;
  mouseWheelEnabled = true;

  /**
   * The format of new text. Reading gives font, size, color and align as the field draws them, and the other
   * properties as last set. Setting applies every property that is not null.
   */
  get defaultTextFormat(): TextFormat {
    const f = new TextFormat();
    Object.assign(f, this._format);
    f.font = this._font === '' ? 'Times New Roman' : this._font;
    f.size = this._size;
    f.color = this._textColor;
    f.align = this._align;
    return f;
  }
  set defaultTextFormat(format: TextFormat) {
    this._applyFormat(format);
  }
  /** As defaultTextFormat: one format holds for the whole field. */
  getTextFormat(_beginIndex = -1, _endIndex = -1): TextFormat {
    return this.defaultTextFormat;
  }
  /** Applies the format to the whole field. A range is not kept apart: it is applied to all the text, and named. */
  setTextFormat(format: TextFormat, beginIndex = -1, endIndex = -1): void {
    const whole = beginIndex < 0 || (beginIndex === 0 && (endIndex < 0 || endIndex >= this._text.length));
    if (!whole) namedLimit('setTextFormat-range', 'TextField.setTextFormat: a format for a part of the text is applied to all of it');
    this._applyFormat(format);
  }
  private _applyFormat(format: TextFormat | null): void {
    if (format === null || format === undefined) return;
    for (const key of Object.keys(format) as (keyof TextFormat)[]) {
      const v = format[key];
      if (v !== null && v !== undefined) (this._format as Record<string, unknown>)[key] = v;
    }
    if (typeof format.font === 'string') this._font = format.font;
    if (typeof format.size === 'number' && Number.isFinite(format.size) && format.size > 0) this._size = format.size;
    if (typeof format.color === 'number') this.textColor = format.color;
    if (format.align === 'left' || format.align === 'right' || format.align === 'center' || format.align === 'justify') this._align = format.align;
    else if (format.align === 'start') this._align = 'left';
    else if (format.align === 'end') this._align = 'right';
  }
  override get width(): number {
    return this._intrinsicWidth;
  }
  override set width(v: number) {
    if (Number.isFinite(v) && v >= 0) this._intrinsicWidth = v;
  }
  override get height(): number {
    return this._intrinsicHeight;
  }
  override set height(v: number) {
    if (Number.isFinite(v) && v >= 0) this._intrinsicHeight = v;
  }
}
registerClassName(TextField, 'TextField');
