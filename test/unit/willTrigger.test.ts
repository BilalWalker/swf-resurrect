import { describe, expect, it } from 'vitest';
import { Event, EventDispatcher, Sprite } from '../../template/shim';

describe('EventDispatcher.willTrigger', () => {
  it('is hasEventListener for an object that is not on a display list', () => {
    const d = new EventDispatcher();
    expect(d.willTrigger('ping')).toBe(false);
    const on = (): void => undefined;
    d.addEventListener('ping', on);
    expect(d.willTrigger('ping')).toBe(true);
    expect(d.willTrigger('other')).toBe(false);
    d.removeEventListener('ping', on);
    expect(d.willTrigger('ping')).toBe(false);
  });

  it('is true when an ancestor listens, where hasEventListener is false', () => {
    const top = new Sprite();
    const mid = new Sprite();
    const leaf = new Sprite();
    top.addChild(mid);
    mid.addChild(leaf);
    const on = (_e: Event): void => undefined;
    top.addEventListener('ping', on);
    expect(leaf.hasEventListener('ping')).toBe(false);
    expect(leaf.willTrigger('ping')).toBe(true);
    expect(mid.willTrigger('ping')).toBe(true);
    expect(top.willTrigger('ping')).toBe(true);
    // A listener below does not count for the object above.
    top.removeEventListener('ping', on);
    leaf.addEventListener('ping', on);
    expect(top.willTrigger('ping')).toBe(false);
    expect(mid.willTrigger('ping')).toBe(false);
    expect(leaf.willTrigger('ping')).toBe(true);
    // Taken off the list, the old ancestors no longer count.
    leaf.removeEventListener('ping', on);
    top.addEventListener('ping', on);
    mid.removeChild(leaf);
    expect(leaf.willTrigger('ping')).toBe(false);
  });
});
