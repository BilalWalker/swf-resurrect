// Events of the loading classes (URLLoader, Loader's LoaderInfo). The type strings and the Error numbers in the texts
// are the flash.events documentation values (neither read in Ruffle nor measured). None of them bubbles.
import { Event } from './events';
import { registerClassName } from './classNames';

/** A load ended because the file was missing, unreadable, of an unknown type, or a child SWF that was not converted. */
export class IOErrorEvent extends Event {
  static readonly IO_ERROR = 'ioError';
  text: string;
  errorID: number;
  constructor(type: string, bubbles = false, cancelable = false, text = '', id = 0) {
    super(type, bubbles, cancelable);
    this.text = text;
    this.errorID = id;
  }
  override clone(): Event {
    return new IOErrorEvent(this.type, this.bubbles, this.cancelable, this.text, this.errorID);
  }
  override toString(): string {
    return this.formatToString('IOErrorEvent', 'type', 'bubbles', 'cancelable', 'eventPhase', 'text');
  }
}

/** A load was refused because its URL leaves the project (another host, an absolute path, ..). */
export class SecurityErrorEvent extends Event {
  static readonly SECURITY_ERROR = 'securityError';
  text: string;
  errorID: number;
  constructor(type: string, bubbles = false, cancelable = false, text = '', id = 0) {
    super(type, bubbles, cancelable);
    this.text = text;
    this.errorID = id;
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

registerClassName(IOErrorEvent, 'IOErrorEvent');
registerClassName(SecurityErrorEvent, 'SecurityErrorEvent');
registerClassName(ProgressEvent, 'ProgressEvent');
