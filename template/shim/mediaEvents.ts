// Events of the microphone and of sound made by script. The Shim dispatches none of them: the Microphone is a stub and
// Sound is silent. The classes exist so a script that names them, or builds and dispatches one itself, runs. The type
// strings are the flash.events documentation values (neither read in Ruffle nor measured). None of them bubbles.
import type { ByteArray } from './ByteArray';
import { Event } from './events';
import { registerClassName } from './classNames';

/** A microphone or camera started or stopped detecting activity. */
export class ActivityEvent extends Event {
  static readonly ACTIVITY = 'activity';
  activating: boolean;
  constructor(type: string, bubbles = false, cancelable = false, activating = false) {
    super(type, bubbles, cancelable);
    this.activating = Boolean(activating);
  }
  override clone(): Event {
    return new ActivityEvent(this.type, this.bubbles, this.cancelable, this.activating);
  }
  override toString(): string {
    return this.formatToString('ActivityEvent', 'type', 'bubbles', 'cancelable', 'eventPhase', 'activating');
  }
}

/** A device or connection reports a status: a code and a level ("status", "warning" or "error"). */
export class StatusEvent extends Event {
  static readonly STATUS = 'status';
  code: string;
  level: string;
  constructor(type: string, bubbles = false, cancelable = false, code = '', level = '') {
    super(type, bubbles, cancelable);
    this.code = String(code);
    this.level = String(level);
  }
  override clone(): Event {
    return new StatusEvent(this.type, this.bubbles, this.cancelable, this.code, this.level);
  }
  override toString(): string {
    return this.formatToString('StatusEvent', 'type', 'bubbles', 'cancelable', 'eventPhase', 'code', 'level');
  }
}

/** A Sound asks for samples, or a Microphone has samples. `data` holds them; `position` is where they start. */
export class SampleDataEvent extends Event {
  static readonly SAMPLE_DATA = 'sampleData';
  position: number;
  data: ByteArray | null;
  constructor(type: string, bubbles = false, cancelable = false, theposition = 0, thedata: ByteArray | null = null) {
    super(type, bubbles, cancelable);
    this.position = Number(theposition);
    this.data = thedata;
  }
  override clone(): Event {
    return new SampleDataEvent(this.type, this.bubbles, this.cancelable, this.position, this.data);
  }
  override toString(): string {
    return this.formatToString('SampleDataEvent', 'type', 'bubbles', 'cancelable', 'eventPhase', 'position');
  }
}
registerClassName(ActivityEvent, 'ActivityEvent');
registerClassName(StatusEvent, 'StatusEvent');
registerClassName(SampleDataEvent, 'SampleDataEvent');
