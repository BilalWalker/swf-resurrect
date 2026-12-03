import { describe, expect, it } from 'vitest';
import { Event, EventDispatcher, MouseEvent } from '../../template/shim';

describe('Event.preventDefault and isDefaultPrevented', () => {
  it('a cancelable event takes the mark', () => {
    const e = new Event('x', false, true);
    expect(e.isDefaultPrevented()).toBe(false);
    e.preventDefault();
    expect(e.isDefaultPrevented()).toBe(true);
  });
  it('an event that is not cancelable does not', () => {
    const e = new Event('x');
    e.preventDefault();
    expect(e.isDefaultPrevented()).toBe(false);
  });
  it('the mark set in a listener is read by the dispatching script; a clone starts unmarked', () => {
    const d = new EventDispatcher();
    d.addEventListener('ask', (e: Event) => e.preventDefault());
    const e = new Event('ask', false, true);
    d.dispatchEvent(e);
    expect(e.isDefaultPrevented()).toBe(true);
    expect(e.clone().isDefaultPrevented()).toBe(false);
  });
  it('subclasses have both', () => {
    const e = new MouseEvent(MouseEvent.CLICK, true, true);
    e.preventDefault();
    expect(e.isDefaultPrevented()).toBe(true);
  });
});
