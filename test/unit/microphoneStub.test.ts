import { describe, expect, it } from 'vitest';
import { ActivityEvent, ByteArray, Microphone, SampleDataEvent, StatusEvent } from '../../template/shim';
import { takeNamedLimits } from '../../template/shim/internal';

describe('flash.media.Microphone stub', () => {
  it('getMicrophone gives one muted microphone with no activity', () => {
    const mic = Microphone.getMicrophone();
    expect(mic).toBeInstanceOf(Microphone);
    expect(Microphone.getMicrophone()).toBe(mic);
    expect([mic.muted, mic.activityLevel]).toEqual([true, -1]);
    expect([Microphone.isSupported, Microphone.names]).toEqual([false, []]);
  });

  it('keeps gain and rate, and the set methods do nothing', () => {
    const mic = Microphone.getMicrophone();
    mic.gain = 100;
    mic.rate = 44;
    mic.setSilenceLevel(5, 1000);
    mic.setLoopBack(false);
    mic.setUseEchoSuppression(true);
    expect([mic.gain, mic.rate, mic.silenceLevel, mic.silenceTimeout, mic.useEchoSuppression]).toEqual([100, 44, 10, 2000, false]);
  });

  it('records the stub and the missing events as Named_Limits', () => {
    takeNamedLimits();
    Microphone.getMicrophone().setLoopBack(false);
    const ids = takeNamedLimits().map((l) => l.id);
    expect(ids).toContain('api-stub:Microphone.getMicrophone');
    expect(ids).toContain('api-stub-no-event:Microphone');
    expect(ids).toContain('api-stub:Microphone.setLoopBack');
  });

  it('takes listeners for the media events and dispatches none by itself', () => {
    const mic = Microphone.getMicrophone();
    const seen: string[] = [];
    const on = (e: { type: string }): void => void seen.push(e.type);
    mic.addEventListener(ActivityEvent.ACTIVITY, on);
    mic.addEventListener(StatusEvent.STATUS, on);
    mic.addEventListener(SampleDataEvent.SAMPLE_DATA, on);
    expect(seen).toEqual([]);
    mic.dispatchEvent(new StatusEvent(StatusEvent.STATUS, false, false, 'Microphone.Muted', 'status'));
    expect(seen).toEqual(['status']);
  });
});

describe('the media events', () => {
  it('keep their own values and clone them', () => {
    const a = new ActivityEvent(ActivityEvent.ACTIVITY, false, false, true).clone() as ActivityEvent;
    const s = new StatusEvent(StatusEvent.STATUS, false, false, 'Microphone.Unmuted', 'status').clone() as StatusEvent;
    const bytes = new ByteArray();
    const d = new SampleDataEvent(SampleDataEvent.SAMPLE_DATA, false, false, 2048, bytes).clone() as SampleDataEvent;
    expect([a.type, a.activating]).toEqual(['activity', true]);
    expect([s.type, s.code, s.level]).toEqual(['status', 'Microphone.Unmuted', 'status']);
    expect([d.type, d.position]).toEqual(['sampleData', 2048]);
    expect(d.data).toBe(bytes);
  });
});
