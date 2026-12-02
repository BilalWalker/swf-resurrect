// flash.filters: the filter classes as values. Each keeps the parameters it is given, under Flash's names and with
// Flash's defaults (from the AS3 language reference as remembered; not measured). None is drawn: a display object
// that is given a non-empty `filters` list says so (Named_Limit `filter-not-drawn:<Class>`, DisplayObject.filters),
// and BitmapData.applyFilter says so too.
import { registerClassName } from './classNames';

/** flash.filters.BitmapFilter: the base class, so that `f is BitmapFilter` and a `BitmapFilter` variable work. */
export class BitmapFilter {
  /** A new filter of the same class with the same values. */
  clone(): BitmapFilter {
    const copy = Object.create(Object.getPrototypeOf(this) as object) as Record<string, unknown>;
    for (const [key, value] of Object.entries(this)) copy[key] = Array.isArray(value) ? value.slice() : value;
    return copy as unknown as BitmapFilter;
  }
}

/** flash.filters.BitmapFilterQuality: the values of a filter's `quality`. */
export class BitmapFilterQuality {
  static readonly LOW = 1;
  static readonly MEDIUM = 2;
  static readonly HIGH = 3;
}

/** flash.filters.BitmapFilterType: the values of `BevelFilter.type`. */
export class BitmapFilterType {
  static readonly INNER = 'inner';
  static readonly OUTER = 'outer';
  static readonly FULL = 'full';
}

export class DropShadowFilter extends BitmapFilter {
  constructor(
    public distance = 4,
    public angle = 45,
    public color = 0,
    public alpha = 1,
    public blurX = 4,
    public blurY = 4,
    public strength = 1,
    public quality = 1,
    public inner = false,
    public knockout = false,
    public hideObject = false,
  ) {
    super();
  }
}

export class BlurFilter extends BitmapFilter {
  constructor(
    public blurX = 4,
    public blurY = 4,
    public quality = 1,
  ) {
    super();
  }
}

export class BevelFilter extends BitmapFilter {
  constructor(
    public distance = 4,
    public angle = 45,
    public highlightColor = 0xffffff,
    public highlightAlpha = 1,
    public shadowColor = 0,
    public shadowAlpha = 1,
    public blurX = 4,
    public blurY = 4,
    public strength = 1,
    public quality = 1,
    public type: string = BitmapFilterType.INNER,
    public knockout = false,
  ) {
    super();
  }
}

const IDENTITY_COLOR_MATRIX: readonly number[] = [1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0];

/** The 4 x 5 colour matrix as 20 numbers, rows first. `matrix` copies on the way in and on the way out, as in Flash. */
export class ColorMatrixFilter extends BitmapFilter {
  private _matrix: number[];
  constructor(matrix: ArrayLike<number> | null = null) {
    super();
    this._matrix = matrix == null ? IDENTITY_COLOR_MATRIX.slice() : Array.from(matrix, Number);
  }
  get matrix(): number[] {
    return this._matrix.slice();
  }
  set matrix(value: ArrayLike<number> | null) {
    this._matrix = value == null ? IDENTITY_COLOR_MATRIX.slice() : Array.from(value, Number);
  }
  override clone(): BitmapFilter {
    return new ColorMatrixFilter(this._matrix);
  }
}

registerClassName(BitmapFilter, 'BitmapFilter');
registerClassName(DropShadowFilter, 'DropShadowFilter');
registerClassName(BlurFilter, 'BlurFilter');
registerClassName(BevelFilter, 'BevelFilter');
registerClassName(ColorMatrixFilter, 'ColorMatrixFilter');
