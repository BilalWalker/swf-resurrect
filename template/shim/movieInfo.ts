import { registerClassName } from './classNames';
import { namedLimit } from './errorSink';
import { Event, EventDispatcher } from './events';
import { ProgressEvent } from './netEvents';

/**
 * What `loaderInfo` of a display object of the movie itself gives (`flash.display.LoaderInfo` of the main SWF). A
 * converted project is one bundle that is loaded whole before any code runs, so `bytesLoaded` equals `bytesTotal`
 * from the start; a preloader that waits for the two to be equal goes on at once. The real byte counts are not
 * kept: both are 1, which a Named_Limit says the first time one is read. After the first frame step the Player
 * sends, once, one `progress` with every byte loaded, then `init` and `complete` (`_sendLoadEvents`), so a preloader
 * that waits for one of them goes on too. Ruffle fires `init` and `complete` of the root after its first frame; the
 * `progress` is ours (Flash sends it while a movie streams in).
 */
export class MovieLoaderInfo extends EventDispatcher {
  readonly url = '';
  readonly parameters: Record<string, string> = {};
  readonly contentType = 'application/x-shockwave-flash';
  private bytes(): number {
    namedLimit('loaderinfo-movie-bytes', 'loaderInfo of the movie: bytesLoaded and bytesTotal are both 1 (the project is loaded whole; the size of the original is not kept)');
    return 1;
  }
  get bytesLoaded(): number {
    return this.bytes();
  }
  get bytesTotal(): number {
    return this.bytes();
  }
  /** Called by the Player after its first frame step. Each listener's error is caught and the others still run. */
  _sendLoadEvents(): void {
    this.dispatchEvent(new ProgressEvent(ProgressEvent.PROGRESS, false, false, 1, 1));
    this.dispatchEvent(new Event(Event.INIT));
    this.dispatchEvent(new Event(Event.COMPLETE));
  }
}
registerClassName(MovieLoaderInfo, 'LoaderInfo');

/** One per page: every display object of the movie gives the same object. */
export const movieLoaderInfo = new MovieLoaderInfo();
