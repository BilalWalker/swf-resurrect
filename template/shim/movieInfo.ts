import { ApplicationDomain } from './ApplicationDomain';
import { registerClassName } from './classNames';
import { namedLimit } from './errorSink';
import { Event, EventDispatcher } from './events';
import { ProgressEvent, UncaughtErrorEvents } from './netEvents';

/**
 * What `loaderInfo` of a display object of the movie itself gives (`flash.display.LoaderInfo` of the main SWF). A
 * converted project is one bundle that is loaded whole before any code runs, so `bytesLoaded` equals `bytesTotal`
 * from the start; a preloader that waits for the two to be equal goes on at once. The real byte counts are not
 * kept: both are 1, which a Named_Limit says the first time one is read. After the first frame step the Player
 * sends, once, one `progress` with every byte loaded, then `init` and `complete` (`_sendLoadEvents`), so a preloader
 * that waits for one of them goes on too. Ruffle fires `init` and `complete` of the root after its first frame; the
 * `progress` is ours (Flash sends it while a movie streams in).
 */
const MOVIE_URL = 'file:///movie.swf';

export class MovieLoaderInfo extends EventDispatcher {
  /**
   * A local file URL, as Flash gives a movie opened from disk. The name is ours: the original file name is not kept.
   * Chosen so that code which takes the host out of the URL (`url.split("/")[2]`) gets the empty string of a local
   * file, not undefined. A Named_Limit says so the first time it is read.
   */
  get url(): string {
    namedLimit('loaderinfo-movie-url', `loaderInfo of the movie: url is ${MOVIE_URL} (a local file URL; the address of the original is not kept)`);
    return MOVIE_URL;
  }
  /** The movie loaded itself, so this is the same URL. */
  get loaderURL(): string {
    return this.url;
  }
  readonly parameters: Record<string, string> = {};
  /** Where a script listens for errors nothing caught; no event is dispatched (netEvents.ts). */
  readonly uncaughtErrorEvents = new UncaughtErrorEvents();
  readonly contentType = 'application/x-shockwave-flash';
  /** The one domain of the project: the classes that `getDefinitionByName` finds. */
  get applicationDomain(): ApplicationDomain {
    return ApplicationDomain.currentDomain;
  }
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
