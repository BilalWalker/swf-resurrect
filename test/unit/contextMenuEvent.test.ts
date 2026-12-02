import { describe, expect, it } from 'vitest';
import { ContextMenuEvent, Event, EventDispatcher, Sprite, Stage, StageQuality } from '../../template/shim';
import { takeNamedLimits } from '../../template/shim/errorSink';

describe('ContextMenuEvent', () => {
  it('has the two type strings and carries mouseTarget and contextMenuOwner', () => {
    expect([ContextMenuEvent.MENU_ITEM_SELECT, ContextMenuEvent.MENU_SELECT]).toEqual(['menuItemSelect', 'menuSelect']);
    const a = new Sprite();
    const b = new Sprite();
    const e = new ContextMenuEvent(ContextMenuEvent.MENU_SELECT, false, false, a, b);
    expect(e).toBeInstanceOf(Event);
    expect([e.type, e.bubbles, e.mouseTarget, e.contextMenuOwner]).toEqual(['menuSelect', false, a, b]);
    const c = e.clone() as ContextMenuEvent;
    expect(c).toBeInstanceOf(ContextMenuEvent);
    expect([c.type, c.mouseTarget, c.contextMenuOwner]).toEqual(['menuSelect', a, b]);
    expect(new ContextMenuEvent('menuSelect').mouseTarget).toBeNull();
  });
  it('a script can dispatch one; registering records that the Player never does, once per call', () => {
    takeNamedLimits();
    const d = new EventDispatcher();
    const seen: string[] = [];
    d.addEventListener(ContextMenuEvent.MENU_ITEM_SELECT, (e: ContextMenuEvent) => seen.push(e.type));
    expect(takeNamedLimits().map((l) => l.id)).toEqual(['context-menu-not-dispatched']);
    d.dispatchEvent(new ContextMenuEvent(ContextMenuEvent.MENU_ITEM_SELECT));
    expect(seen).toEqual(['menuItemSelect']);
    d.addEventListener('enterFrame', () => undefined);
    expect(takeNamedLimits()).toEqual([]);
  });
});

describe('a listener typed Function', () => {
  it('is added, called with the event, found again and removed', () => {
    const d = new EventDispatcher();
    const seen: unknown[] = [];
    const f: Function = (e: Event) => seen.push(e.type);
    d.addEventListener('go', f);
    d.addEventListener('go', f);
    d.dispatchEvent(new Event('go'));
    expect(seen).toEqual(['go']);
    expect(d.hasEventListener('go')).toBe(true);
    d.removeEventListener('go', f);
    expect(d.hasEventListener('go')).toBe(false);
  });
});

describe('Stage.quality', () => {
  it('starts HIGH, stores what is set in upper case and records stage-quality', () => {
    takeNamedLimits();
    const s = new Stage();
    expect(s.quality).toBe('HIGH');
    s.quality = StageQuality.LOW;
    expect(s.quality).toBe('LOW');
    expect(takeNamedLimits().map((l) => l.id)).toEqual(['stage-quality']);
  });
});
