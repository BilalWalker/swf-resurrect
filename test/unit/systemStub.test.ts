import { describe, expect, it } from 'vitest';
import { System } from '../../template/shim';

describe('flash.system.System stub', () => {
  it('gives neutral values', () => {
    expect([System.totalMemory, System.totalMemoryNumber, System.freeMemory, System.privateMemory]).toEqual([0, 0, 0, 0]);
    expect(System.vmVersion).toBe('');
    expect(System.useCodePage).toBe(false);
  });

  it('its methods do nothing and do not throw', () => {
    expect(() => {
      System.gc();
      System.pause();
      System.resume();
      System.exit(0);
      System.setClipboard('text');
      System.disposeXML(null);
    }).not.toThrow();
  });

  it('useCodePage can be set and read back', () => {
    System.useCodePage = true;
    expect(System.useCodePage).toBe(true);
    System.useCodePage = false;
  });
});
