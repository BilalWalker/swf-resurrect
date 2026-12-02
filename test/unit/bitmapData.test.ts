import { afterEach, describe, expect, it } from 'vitest';
import { Bitmap } from '../../template/shim/Bitmap';
import { BitmapData, BitmapDataChannel, setDisplayRasterizer, setEmbeddedPixelsLookup } from '../../template/shim/BitmapData';
import { ByteArray } from '../../template/shim/ByteArray';
import { ColorTransform } from '../../template/shim/ColorTransform';
import { Matrix } from '../../template/shim/Matrix';
import { Point } from '../../template/shim/Point';
import { Rectangle } from '../../template/shim/Rectangle';
import { Sprite } from '../../template/shim/Sprite';
import { takeNamedLimits } from '../../template/shim/errorSink';
import { ArgumentError } from '../../template/shim/errors';

const hex = (n: number): string => (n >>> 0).toString(16).padStart(8, '0');

afterEach(() => {
  setDisplayRasterizer(null);
  setEmbeddedPixelsLookup(null);
  takeNamedLimits();
});

describe('BitmapData construction', () => {
  it('fills with the fill colour; an opaque one has alpha 255', () => {
    const t = new BitmapData(3, 2);
    expect([t.width, t.height, t.transparent]).toEqual([3, 2, true]);
    expect(hex(t.getPixel32(2, 1))).toBe('ffffffff');
    const o = new BitmapData(2, 2, false, 0x00336699);
    expect(hex(o.getPixel32(0, 0))).toBe('ff336699');
    expect(o.getPixel(0, 0)).toBe(0x336699);
    expect(new BitmapData(1, 1, true, 0x80102030).getPixel32(0, 0) >>> 0).toBe(0x80102030);
    expect(t.rect).toEqual(new Rectangle(0, 0, 3, 2));
  });

  it('refuses a size of 0, a side over 8191 or too many pixels (#2015)', () => {
    for (const [w, h] of [[0, 5], [5, -1], [8192, 1], [8191, 8191]]) {
      expect(() => new BitmapData(w, h)).toThrow(ArgumentError);
    }
  });
});

describe('pixels', () => {
  it('set and get, out of bounds gives 0 and changes nothing', () => {
    const b = new BitmapData(4, 4, true, 0);
    b.setPixel32(1, 2, 0x80ff0000);
    expect(hex(b.getPixel32(1, 2))).toBe('80ff0000');
    b.setPixel(1, 2, 0x00ff00);
    expect(hex(b.getPixel32(1, 2))).toBe('8000ff00');
    b.setPixel32(10, 10, 0xffffffff);
    expect(b.getPixel32(10, 10)).toBe(0);
    expect(b.getPixel32(-1, 0)).toBe(0);
  });

  it('fillRect is clipped to the BitmapData', () => {
    const b = new BitmapData(4, 4, true, 0);
    b.fillRect(new Rectangle(2, 2, 10, 10), 0xff0000ff);
    expect(hex(b.getPixel32(3, 3))).toBe('ff0000ff');
    expect(b.getPixel32(1, 1)).toBe(0);
  });

  it('getPixels and setPixels use ARGB big-endian ints; getVector and setVector match', () => {
    const b = new BitmapData(2, 1, true, 0);
    b.setPixel32(0, 0, 0x11223344);
    b.setPixel32(1, 0, 0xaabbccdd);
    const bytes = b.getPixels(b.rect);
    expect(bytes.length).toBe(8);
    expect([bytes.readUnsignedInt(), bytes.readUnsignedInt()].map(hex)).toEqual(['11223344', 'aabbccdd']);
    const c = new BitmapData(2, 1, true, 0);
    bytes.position = 0;
    c.setPixels(c.rect, bytes);
    expect(c.getVector(c.rect).map(hex)).toEqual(['11223344', 'aabbccdd']);
    c.setVector(new Rectangle(1, 0, 1, 1), [0xff000000]);
    expect(hex(c.getPixel32(1, 0))).toBe('ff000000');
    const ba = new ByteArray();
    ba.writeUnsignedInt(0x01020304);
    ba.position = 0;
    c.setPixels(new Rectangle(0, 0, 1, 1), ba);
    expect(hex(c.getPixel32(0, 0))).toBe('01020304');
  });

  it('raises the version on every change', () => {
    const b = new BitmapData(2, 2);
    const v = b._version;
    b.setPixel(0, 0, 1);
    b.fillRect(b.rect, 0);
    expect(b._version).toBe(v + 2);
  });
});

describe('copying', () => {
  it('copyPixels replaces, or blends with mergeAlpha, at the destination point', () => {
    const src = new BitmapData(2, 2, true, 0x80ff0000);
    const dst = new BitmapData(4, 4, true, 0xff0000ff);
    dst.copyPixels(src, src.rect, new Point(1, 1));
    expect(hex(dst.getPixel32(1, 1))).toBe('80ff0000');
    expect(hex(dst.getPixel32(0, 0))).toBe('ff0000ff');
    const dst2 = new BitmapData(2, 2, true, 0xff0000ff);
    dst2.copyPixels(src, src.rect, new Point(0, 0), null, null, true);
    const p = dst2.getPixel32(0, 0);
    expect(p >>> 24).toBe(255);
    expect((p >>> 16) & 255).toBeGreaterThan(120);
    expect(p & 255).toBeGreaterThan(120);
  });

  it('copyPixels into an opaque BitmapData blends and keeps alpha 255', () => {
    const src = new BitmapData(1, 1, true, 0x00ff0000);
    const dst = new BitmapData(1, 1, false, 0x0000ff00);
    dst.copyPixels(src, src.rect, new Point(0, 0));
    expect(hex(dst.getPixel32(0, 0))).toBe('ff00ff00');
  });

  it('copyPixels takes the alpha of alphaBitmapData', () => {
    const src = new BitmapData(1, 1, true, 0xffff0000);
    const mask = new BitmapData(1, 1, true, 0x80000000);
    const dst = new BitmapData(1, 1, true, 0);
    dst.copyPixels(src, src.rect, new Point(0, 0), mask, new Point(0, 0));
    expect(dst.getPixel32(0, 0) >>> 24).toBe(128);
  });

  it('copyChannel copies one channel into another', () => {
    const src = new BitmapData(1, 1, true, 0xff7f0000);
    const dst = new BitmapData(1, 1, true, 0xff000000);
    dst.copyChannel(src, src.rect, new Point(0, 0), BitmapDataChannel.RED, BitmapDataChannel.ALPHA);
    expect(dst.getPixel32(0, 0) >>> 24).toBe(0x7f);
  });

  it('clone is independent; dispose makes the data invalid', () => {
    const a = new BitmapData(1, 1, true, 0xff112233);
    const c = a.clone();
    a.setPixel32(0, 0, 0);
    expect(hex(c.getPixel32(0, 0))).toBe('ff112233');
    a.dispose();
    expect(() => a.width).toThrow(ArgumentError);
  });
});

describe('draw', () => {
  it('draws a BitmapData through a matrix and a colour transform, clipped', () => {
    const src = new BitmapData(2, 2, true, 0xffff0000);
    const dst = new BitmapData(6, 6, true, 0);
    const m = new Matrix();
    m.scale(2, 2);
    m.translate(1, 1);
    dst.draw(src, m, new ColorTransform(0, 1, 1, 1, 0, 0, 255, 0), null, new Rectangle(0, 0, 4, 6));
    expect(hex(dst.getPixel32(1, 1))).toBe('ff0000ff');
    expect(hex(dst.getPixel32(3, 4))).toBe('ff0000ff');
    expect(dst.getPixel32(0, 0)).toBe(0);
    expect(dst.getPixel32(4, 4)).toBe(0); // outside the clip
  });

  it('draws a Bitmap from its BitmapData, ignoring the Bitmap\'s own transform', () => {
    const bmp = new Bitmap(new BitmapData(1, 1, true, 0xff00ff00));
    bmp.x = 50;
    const dst = new BitmapData(2, 2, true, 0);
    dst.draw(bmp);
    expect(hex(dst.getPixel32(0, 0))).toBe('ff00ff00');
  });

  it('draws another display object through the renderer, or records a limit without one', () => {
    const dst = new BitmapData(2, 1, true, 0);
    dst.draw(new Sprite());
    expect(takeNamedLimits().map((l) => l.id)).toContain('bitmapdata-draw-display-object');
    setDisplayRasterizer((_s, _m, w, h) => {
      const data = new Uint8ClampedArray(w * h * 4);
      data.set([10, 20, 30, 255], 4);
      return { width: w, height: h, data };
    });
    dst.draw(new Sprite());
    expect(dst.getPixel32(0, 0)).toBe(0);
    expect(hex(dst.getPixel32(1, 0))).toBe('ff0a141e');
  });
});

describe('other operations', () => {
  it('colorTransform, scroll and floodFill', () => {
    const b = new BitmapData(3, 1, true, 0xff808080);
    b.colorTransform(new Rectangle(0, 0, 1, 1), new ColorTransform(2, 0, 1, 1, 0, 0, 0, 0));
    expect(hex(b.getPixel32(0, 0))).toBe('ffff0080');
    b.scroll(1, 0);
    expect(hex(b.getPixel32(1, 0))).toBe('ffff0080');
    const f = new BitmapData(3, 3, true, 0xffffffff);
    f.setPixel32(1, 0, 0xff000000);
    f.setPixel32(1, 1, 0xff000000);
    f.setPixel32(1, 2, 0xff000000);
    f.floodFill(0, 0, 0xffff0000);
    expect(hex(f.getPixel32(0, 2))).toBe('ffff0000');
    expect(hex(f.getPixel32(2, 0))).toBe('ffffffff');
  });

  it('noise and the other unsupported operations are Named_Limits', () => {
    const b = new BitmapData(1, 1);
    b.perlinNoise(10, 10, 1, 1, true, true);
    expect(b.threshold()).toBe(0);
    expect(takeNamedLimits().map((l) => l.id)).toEqual(['bitmapdata-perlinNoise', 'bitmapdata-threshold']);
  });
});

describe('Bitmap', () => {
  it('takes the size of its BitmapData and changes with it', () => {
    const bmp = new Bitmap(new BitmapData(30, 20));
    expect([bmp.width, bmp.height]).toEqual([30, 20]);
    bmp.scaleX = 2;
    expect(bmp.width).toBe(60);
    bmp.bitmapData = new BitmapData(5, 5);
    expect(bmp.height).toBe(5);
    expect(new Bitmap().width).toBe(0);
  });
});

describe('embedded bitmaps', () => {
  it('a linked subclass takes the image of its symbol, whatever size it passes', () => {
    class Img extends BitmapData {
      constructor(w = 0, h = 0) {
        super(w, h);
      }
    }
    setEmbeddedPixelsLookup((cls) => (cls === Img ? { width: 2, height: 1, data: new Uint8ClampedArray([1, 2, 3, 255, 4, 5, 6, 128]) } : null));
    const img = new Img();
    expect([img.width, img.height]).toEqual([2, 1]);
    expect(hex(img.getPixel32(1, 0))).toBe('80040506');
    expect(new BitmapData(1, 1).width).toBe(1);
  });
});

describe('embedded Bitmap subclasses', () => {
  it('a Bitmap subclass linked to a bitmap symbol shows its image; a plain Bitmap does not look it up', () => {
    class Asset extends Bitmap {}
    class Child extends Asset {}
    setEmbeddedPixelsLookup((cls) => (cls === Asset || cls === Child ? { width: 3, height: 2, data: new Uint8ClampedArray(24).fill(255) } : null));
    expect([new Child().width, new Child().height]).toEqual([3, 2]);
    expect(new Bitmap().bitmapData).toBeNull();
  });
});
