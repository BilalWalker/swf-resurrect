import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadImage } from '../../template/runtime/pixi/pixiBackend';

/** Stands in for the browser's Image: records what was set, in order, and loads or fails on `src`. */
function fakeImage(fail: boolean): { log: string[] } {
  const log: string[] = [];
  class FakeImage {
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    set crossOrigin(v: string) {
      log.push(`crossOrigin=${v}`);
    }
    set src(v: string) {
      log.push(`src=${v}`);
      queueMicrotask(() => (fail ? this.onerror?.() : this.onload?.()));
    }
  }
  vi.stubGlobal('Image', FakeImage);
  return { log };
}

describe('bitmap image loading', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('asks for the image as a CORS request before it sets the address', async () => {
    const { log } = fakeImage(false);
    await loadImage('assets/images/94.png');
    expect(log).toEqual(['crossOrigin=anonymous', 'src=assets/images/94.png']);
  });

  it('names the image when it fails to load', async () => {
    fakeImage(true);
    await expect(loadImage('assets/images/94.png')).rejects.toThrow('bitmap fill: image failed to load: assets/images/94.png');
  });
});
