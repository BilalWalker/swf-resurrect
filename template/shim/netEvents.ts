// Events of the loading classes (URLLoader, Loader's LoaderInfo). The type strings and the Error numbers in the texts
// are the flash.events documentation values (neither read in Ruffle nor measured). None of them bubbles.
import { namedLimit } from './errorSink';
import { Event, EventDispatcher } from './events';
import { registerClassName } from './classNames';

/** flash.events.ErrorEvent: the base of the events that carry an error text. */
export class ErrorEvent extends Event {
  static readonly ERROR = 'error';
  text: string;
  errorID: number;
  constructor(type: string, bubbles = false, cancelable = false, text = '', id = 0) {
    super(type, bubbles, cancelable);
    this.text = text;
    this.errorID = id;
  }
  override clone(): Event {
    return new ErrorEvent(this.type, this.bubbles, this.cancelable, this.text, this.errorID);
  }
  override toString(): string {
    return this.formatToString('ErrorEvent', 'type', 'bubbles', 'cancelable', 'eventPhase', 'text');
  }
}

/**
 * flash.events.UncaughtErrorEvent: an error no script caught. `error` is what was thrown. The Shim dispatches none
 * (see UncaughtErrorEvents).
 */
export class UncaughtErrorEvent extends ErrorEvent {
  static readonly UNCAUGHT_ERROR = 'uncaughtError';
  error: any;
  constructor(type: string = UncaughtErrorEvent.UNCAUGHT_ERROR, bubbles = true, cancelable = true, error_in: any = null) {
    super(type, bubbles, cancelable);
    this.error = error_in;
  }
  override clone(): Event {
    return new UncaughtErrorEvent(this.type, this.bubbles, this.cancelable, this.error);
  }
  override toString(): string {
    return this.formatToString('UncaughtErrorEvent', 'type', 'bubbles', 'cancelable', 'eventPhase');
  }
}

/**
 * flash.events.UncaughtErrorEvents: what `loaderInfo.uncaughtErrorEvents` gives. A script adds its listener here.
 * Nothing is dispatched: an error a script does not catch is caught by the Player, reported in the run's own error
 * list, and the game goes on; the Named_Limit `uncaught-error-events-silent` says so when a listener is added.
 */
export class UncaughtErrorEvents extends EventDispatcher {
  override addEventListener(...args: Parameters<EventDispatcher['addEventListener']>): void {
    namedLimit('uncaught-error-events-silent', 'a listener was added to uncaughtErrorEvents: no uncaughtError event is dispatched; errors are in the run report');
    super.addEventListener(...args);
  }
}

/** A load ended because the file was missing, unreadable, of an unknown type, or a child SWF that was not converted. */
export class IOErrorEvent extends ErrorEvent {
  static readonly IO_ERROR = 'ioError';
  constructor(type: string, bubbles = false, cancelable = false, text = '', id = 0) {
    super(type, bubbles, cancelable, text, id);
  }
  override clone(): Event {
    return new IOErrorEvent(this.type, this.bubbles, this.cancelable, this.text, this.errorID);
  }
  override toString(): string {
    return this.formatToString('IOErrorEvent', 'type', 'bubbles', 'cancelable', 'eventPhase', 'text');
  }
}

/** A load was refused because its URL leaves the project (another host, an absolute path, ..). */
export class SecurityErrorEvent extends ErrorEvent {
  static readonly SECURITY_ERROR = 'securityError';
  constructor(type: string, bubbles = false, cancelable = false, text = '', id = 0) {
    super(type, bubbles, cancelable, text, id);
  }
  override clone(): Event {
    return new SecurityErrorEvent(this.type, this.bubbles, this.cancelable, this.text, this.errorID);
  }
  override toString(): string {
    return this.formatToString('SecurityErrorEvent', 'type', 'bubbles', 'cancelable', 'eventPhase', 'text');
  }
}

/** Bytes arrived. The loaders send one progress event with the whole file, before `complete`. */
export class ProgressEvent extends Event {
  static readonly PROGRESS = 'progress';
  bytesLoaded: number;
  bytesTotal: number;
  constructor(type: string, bubbles = false, cancelable = false, bytesLoaded = 0, bytesTotal = 0) {
    super(type, bubbles, cancelable);
    this.bytesLoaded = bytesLoaded;
    this.bytesTotal = bytesTotal;
  }
  override clone(): Event {
    return new ProgressEvent(this.type, this.bubbles, this.cancelable, this.bytesLoaded, this.bytesTotal);
  }
  override toString(): string {
    return this.formatToString('ProgressEvent', 'type', 'bubbles', 'cancelable', 'eventPhase', 'bytesLoaded', 'bytesTotal');
  }
}

registerClassName(ErrorEvent, 'ErrorEvent');
registerClassName(UncaughtErrorEvent, 'UncaughtErrorEvent');
registerClassName(UncaughtErrorEvents, 'UncaughtErrorEvents');
registerClassName(IOErrorEvent, 'IOErrorEvent');
registerClassName(SecurityErrorEvent, 'SecurityErrorEvent');
registerClassName(ProgressEvent, 'ProgressEvent');
