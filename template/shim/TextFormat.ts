/** flash.text.TextFormatAlign. */
export class TextFormatAlign {
  static readonly LEFT = 'left';
  static readonly RIGHT = 'right';
  static readonly CENTER = 'center';
  static readonly JUSTIFY = 'justify';
  static readonly START = 'start';
  static readonly END = 'end';
}

/**
 * flash.text.TextFormat: how text looks. Every property starts null, which means "not set": applying a format to a
 * TextField changes only what is not null. A TextField draws font, size, color and align; the other properties are
 * kept and read back and change nothing on screen.
 */
export class TextFormat {
  font: string | null;
  size: number | null;
  color: number | null;
  bold: boolean | null;
  italic: boolean | null;
  underline: boolean | null;
  url: string | null;
  target: string | null;
  align: string | null;
  leftMargin: number | null;
  rightMargin: number | null;
  indent: number | null;
  leading: number | null;
  blockIndent: number | null = null;
  bullet: boolean | null = null;
  kerning: boolean | null = null;
  letterSpacing: number | null = null;
  tabStops: number[] | null = null;
  constructor(
    font: string | null = null,
    size: number | null = null,
    color: number | null = null,
    bold: boolean | null = null,
    italic: boolean | null = null,
    underline: boolean | null = null,
    url: string | null = null,
    target: string | null = null,
    align: string | null = null,
    leftMargin: number | null = null,
    rightMargin: number | null = null,
    indent: number | null = null,
    leading: number | null = null,
  ) {
    this.font = font;
    this.size = size;
    this.color = color;
    this.bold = bold;
    this.italic = italic;
    this.underline = underline;
    this.url = url;
    this.target = target;
    this.align = align;
    this.leftMargin = leftMargin;
    this.rightMargin = rightMargin;
    this.indent = indent;
    this.leading = leading;
  }
}
