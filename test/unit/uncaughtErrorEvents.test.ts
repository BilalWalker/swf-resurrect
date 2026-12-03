import { describe, expect, it } from 'vitest';
import {
  ErrorEvent, Event, EventDispatcher, IOErrorEvent, Loader, SecurityErrorEvent, UncaughtErrorEvent, UncaughtErrorEvents,
} from '../../template/shim';
import { takeNamedLimits } from '../../template/shim/internal';
import { movieLoaderInfo } from '../../template/shim/movieInfo';

describe('loaderInfo.uncaughtErrorEvents', () => {
  it('is one EventDispatcher on the movie and on a Loader', () => {
    const a = movieLoaderInfo.uncaughtErrorEvents;
    expect(a).toBeInstanceOf(UncaughtErrorEvents);
    expect(a).toBeInstanceOf(EventDispatcher);
    expect(movieLoaderInfo.uncaughtErrorEvents).toBe(a);
    const l = new Loader();
    expect(l.contentLoaderInfo.uncaughtErrorEvents).toBeInstanceOf(UncaughtErrorEvents);
    expect(l.contentLoaderInfo.uncaughtErrorEvents).not.toBe(a);
  });

  it('takes a listener and names that nothing is dispatched', () => {
    takeNamedLimits();
    const seen: unknown[] = [];
    const events = new Loader().contentLoaderInfo.uncaughtErrorEvents;
    events.addEventListener(UncaughtErrorEvent.UNCAUGHT_ERROR, (e: Event) => void seen.push((e as UncaughtErrorEvent).error));
    expect(takeNamedLimits().map((l) => l.id)).toContain('uncaught-error-events-silent');
    expect(seen).toEqual([]);
    const thrown = new Error('boom');
    events.dispatchEvent(new UncaughtErrorEvent(UncaughtErrorEvent.UNCAUGHT_ERROR, true, true, thrown));
    expect(seen).toEqual([thrown]);
  });
});

describe('the error events', () => {
  it('UncaughtErrorEvent keeps the error and its defaults', () => {
    const e = new UncaughtErrorEvent();
    expect([e.type, e.bubbles, e.cancelable, e.error]).toEqual(['uncaughtError', true, true, null]);
    const thrown = new Error('x');
    const c = new UncaughtErrorEvent('uncaughtError', false, false, thrown).clone() as UncaughtErrorEvent;
    expect(c).toBeInstanceOf(ErrorEvent);
    expect(c.error).toBe(thrown);
  });
  it('ErrorEvent keeps text and errorID; IOErrorEvent and SecurityErrorEvent are ErrorEvents', () => {
    const e = new ErrorEvent(ErrorEvent.ERROR, false, false, 'why', 7).clone() as ErrorEvent;
    expect([e.type, e.text, e.errorID]).toEqual(['error', 'why', 7]);
    const io = new IOErrorEvent(IOErrorEvent.IO_ERROR, false, false, 'gone', 2035);
    expect(io).toBeInstanceOf(ErrorEvent);
    expect([io.text, io.errorID]).toEqual(['gone', 2035]);
    expect(new SecurityErrorEvent(SecurityErrorEvent.SECURITY_ERROR)).toBeInstanceOf(ErrorEvent);
  });
});
