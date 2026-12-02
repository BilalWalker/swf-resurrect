import { describe, expect, it } from 'vitest';
import { BitmapData, Graphics, Rectangle } from '../../template/shim';
import { takeNamedLimits } from '../../template/shim/errorSink';

describe('Graphics.beginBitmapFill', () => {
  it('fills with the one colour of an opaque bitmap, and says so', () => {
    takeNamedLimits();
    const g = new Graphics();
    g.beginBitmapFill(new BitmapData(40, 30, false, 0x336699), null, true, false);
    g.drawRect(0, 0, 10, 10);
    g.endFill();
    expect(g._prims[0]).toEqual({ k: 'beginFill', color: 0x336699 });
    expect(takeNamedLimits().map((l) => l.id)).toContain('bitmap-fill-solid');
  });

  it('averages the sampled pixels', () => {
    const bd = new BitmapData(32, 32, false, 0x000000);
    bd.fillRect(new Rectangle(0, 0, 16, 32), 0xffffff);
    const g = new Graphics();
    g.beginBitmapFill(bd);
    expect(g._prims[0]).toEqual({ k: 'beginFill', color: 0x808080 });
  });

  it('gives no fill for a mostly transparent bitmap, and ends the fill before it', () => {
    const g = new Graphics();
    g.beginFill(0xff0000);
    g.beginBitmapFill(new BitmapData(8, 8, true, 0x20ffffff));
    g.drawRect(0, 0, 10, 10);
    expect(g._prims.filter((p) => p.k === 'beginFill')).toEqual([{ k: 'beginFill', color: 0xff0000 }]);
    expect(g._prims[1]).toEqual({ k: 'endFill' });
  });

  it('weights the colour by alpha', () => {
    const bd = new BitmapData(2, 1, true, 0xff0000ff);
    bd.setPixel32(1, 0, 0x4000ff00);
    const g = new Graphics();
    g.beginBitmapFill(bd);
    const p = g._prims[0] as { k: string; color: number };
    expect(p.k).toBe('beginFill');
    expect(p.color & 0xff).toBeGreaterThan(190);
    expect((p.color >> 8) & 0xff).toBeLessThan(60);
  });

  it('throws on a null bitmap', () => {
    expect(() => new Graphics().beginBitmapFill(null as never)).toThrow(TypeError);
  });
});
