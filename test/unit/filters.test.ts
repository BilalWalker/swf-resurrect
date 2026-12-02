// DisplayObject.filters and GlowFilter (as3-coverage task 16.3). Validates: Requirements 16.1 to 16.4
import { describe, expect, it } from 'vitest';
import { takeNamedLimits } from '../../template/shim/errorSink';
import { BevelFilter, BitmapFilter, BitmapFilterQuality, BitmapFilterType, BlurFilter, ColorMatrixFilter, DropShadowFilter } from '../../template/shim/Filters';
import { GlowFilter } from '../../template/shim/GlowFilter';
import { Sprite } from '../../template/shim/Sprite';
describe('filters', () => {
  it('GlowFilter stores its five values under their names', () => {
    const g = new GlowFilter(0x00ff00, 0.5, 4, 8, 3);
    expect([g.color, g.alpha, g.blurX, g.blurY, g.strength]).toEqual([0x00ff00, 0.5, 4, 8, 3]);
    g.strength = 9;
    expect(g.strength).toBe(9);
  });
  it('the setter and the getter copy', () => {
    const s = new Sprite();
    const f = new GlowFilter();
    const list = [f];
    s.filters = list;
    list.push(new GlowFilter());
    expect(s.filters).toEqual([f]);
    s.filters.pop();
    expect(s.filters).toEqual([f]);
    expect(s.filters).not.toBe(s.filters);
  });
  it('a non-empty list names the filter class as not drawn, an empty one does not', () => {
    takeNamedLimits();
    const s = new Sprite();
    s.filters = [];
    expect(takeNamedLimits()).toEqual([]);
    s.filters = [new GlowFilter()];
    expect(takeNamedLimits().map((l) => l.id)).toEqual(['filter-not-drawn:GlowFilter']);
  });
  it('DropShadowFilter, BlurFilter and BevelFilter keep their parameters, with the Flash defaults', () => {
    const d = new DropShadowFilter();
    expect([d.distance, d.angle, d.color, d.alpha, d.blurX, d.blurY, d.strength, d.quality, d.inner, d.knockout, d.hideObject]).toEqual([4, 45, 0, 1, 4, 4, 1, 1, false, false, false]);
    const d2 = new DropShadowFilter(2, 90, 0x333333, 0.5, 8, 9, 3, BitmapFilterQuality.HIGH, true, true, true);
    expect([d2.distance, d2.angle, d2.color, d2.alpha, d2.blurX, d2.blurY, d2.strength, d2.quality, d2.inner, d2.knockout, d2.hideObject]).toEqual([2, 90, 0x333333, 0.5, 8, 9, 3, 3, true, true, true]);
    const b = new BlurFilter();
    expect([b.blurX, b.blurY, b.quality]).toEqual([4, 4, 1]);
    const v = new BevelFilter();
    expect([v.distance, v.angle, v.highlightColor, v.highlightAlpha, v.shadowColor, v.shadowAlpha, v.blurX, v.blurY, v.strength, v.quality, v.type, v.knockout]).toEqual([4, 45, 0xffffff, 1, 0, 1, 4, 4, 1, 1, BitmapFilterType.INNER, false]);
    const g = new GlowFilter();
    expect([g.quality, g.inner, g.knockout]).toEqual([1, false, false]);
  });
  it('ColorMatrixFilter starts as the identity and copies its matrix in and out', () => {
    const c = new ColorMatrixFilter();
    expect(c.matrix).toEqual([1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0]);
    const m = new Array<number>(20).fill(0.5);
    c.matrix = m;
    m[0] = 9;
    expect(c.matrix[0]).toBe(0.5);
    c.matrix[0] = 7;
    expect(c.matrix[0]).toBe(0.5);
  });
  it('every filter is a BitmapFilter and clone gives an equal filter of the same class', () => {
    const all = [new DropShadowFilter(1, 2, 3), new BlurFilter(7), new BevelFilter(9), new ColorMatrixFilter(new Array<number>(20).fill(2)), new GlowFilter(5)];
    for (const f of all) {
      expect(f).toBeInstanceOf(BitmapFilter);
      const copy = f.clone();
      expect(copy).not.toBe(f);
      expect(copy.constructor).toBe(f.constructor);
      expect(copy).toEqual(f);
    }
    const blur = new BlurFilter(7);
    const copy = blur.clone() as BlurFilter;
    copy.blurX = 1;
    expect(blur.blurX).toBe(7);
  });
  it('each class is named when a non-empty list is set', () => {
    takeNamedLimits();
    const s = new Sprite();
    s.filters = [new DropShadowFilter(), new BlurFilter(), new BevelFilter(), new ColorMatrixFilter()];
    expect(takeNamedLimits().map((l) => l.id)).toEqual([
      'filter-not-drawn:DropShadowFilter', 'filter-not-drawn:BlurFilter', 'filter-not-drawn:BevelFilter', 'filter-not-drawn:ColorMatrixFilter',
    ]);
  });
});
