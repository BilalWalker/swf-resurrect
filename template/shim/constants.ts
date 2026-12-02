// Flash classes that hold names only: the values a property takes. They exist so that code which names one runs;
// whether the property they belong to has an effect is said where that property is.

/** flash.display.StageQuality: the values of `Stage.quality`. */
export class StageQuality {
  static readonly LOW = 'low';
  static readonly MEDIUM = 'medium';
  static readonly HIGH = 'high';
  static readonly BEST = 'best';
  static readonly HIGH_8X8 = '8x8';
  static readonly HIGH_8X8_LINEAR = '8x8linear';
  static readonly HIGH_16X16 = '16x16';
  static readonly HIGH_16X16_LINEAR = '16x16linear';
}

/** flash.display.StageAlign: the values of `Stage.align`. */
export class StageAlign {
  static readonly TOP = 'T';
  static readonly BOTTOM = 'B';
  static readonly LEFT = 'L';
  static readonly RIGHT = 'R';
  static readonly TOP_LEFT = 'TL';
  static readonly TOP_RIGHT = 'TR';
  static readonly BOTTOM_LEFT = 'BL';
  static readonly BOTTOM_RIGHT = 'BR';
}

/** flash.display.StageDisplayState: the values of `Stage.displayState`. */
export class StageDisplayState {
  static readonly NORMAL = 'normal';
  static readonly FULL_SCREEN = 'fullScreen';
  static readonly FULL_SCREEN_INTERACTIVE = 'fullScreenInteractive';
}

/** flash.text.TextFieldAutoSize: the values of `TextField.autoSize`. */
export class TextFieldAutoSize {
  static readonly NONE = 'none';
  static readonly LEFT = 'left';
  static readonly CENTER = 'center';
  static readonly RIGHT = 'right';
}

/** flash.text.TextFieldType: the values of `TextField.type`. */
export class TextFieldType {
  static readonly DYNAMIC = 'dynamic';
  static readonly INPUT = 'input';
}

/** flash.text.AntiAliasType: the values of `TextField.antiAliasType`. */
export class AntiAliasType {
  static readonly NORMAL = 'normal';
  static readonly ADVANCED = 'advanced';
}

/** flash.text.GridFitType: the values of `TextField.gridFitType`. */
export class GridFitType {
  static readonly NONE = 'none';
  static readonly PIXEL = 'pixel';
  static readonly SUBPIXEL = 'subpixel';
}

/** flash.display.BlendMode: the values of `DisplayObject.blendMode`. */
export class BlendMode {
  static readonly NORMAL = 'normal';
  static readonly LAYER = 'layer';
  static readonly MULTIPLY = 'multiply';
  static readonly SCREEN = 'screen';
  static readonly LIGHTEN = 'lighten';
  static readonly DARKEN = 'darken';
  static readonly DIFFERENCE = 'difference';
  static readonly ADD = 'add';
  static readonly SUBTRACT = 'subtract';
  static readonly INVERT = 'invert';
  static readonly ALPHA = 'alpha';
  static readonly ERASE = 'erase';
  static readonly OVERLAY = 'overlay';
  static readonly HARDLIGHT = 'hardlight';
  static readonly SHADER = 'shader';
}

/** flash.display.LineScaleMode: the `scaleMode` argument of `Graphics.lineStyle`. */
export class LineScaleMode {
  static readonly NORMAL = 'normal';
  static readonly NONE = 'none';
  static readonly VERTICAL = 'vertical';
  static readonly HORIZONTAL = 'horizontal';
}

/** flash.display.CapsStyle: the `caps` argument of `Graphics.lineStyle`. */
export class CapsStyle {
  static readonly NONE = 'none';
  static readonly ROUND = 'round';
  static readonly SQUARE = 'square';
}

/** flash.display.JointStyle: the `joints` argument of `Graphics.lineStyle`. */
export class JointStyle {
  static readonly BEVEL = 'bevel';
  static readonly MITER = 'miter';
  static readonly ROUND = 'round';
}

/** flash.ui.KeyLocation: the values of `KeyboardEvent.keyLocation`. */
export class KeyLocation {
  static readonly STANDARD = 0;
  static readonly LEFT = 1;
  static readonly RIGHT = 2;
  static readonly NUM_PAD = 3;
  static readonly D_PAD = 4;
}
