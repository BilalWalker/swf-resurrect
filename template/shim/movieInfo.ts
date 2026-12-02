import { registerClassName } from './classNames';
import { namedLimit } from './errorSink';
import { EventDispatcher } from './events';

/**
 * What `loaderInfo` of a display object of the movie itself gives (`flash.display.LoaderInfo` of the main SWF). A
 * converted project is one bundle that is loaded whole before any code runs, so `bytesLoaded` equals `bytesTotal`
 * from the start; a preloader that waits for the two to be equal goes on at once. The real byte counts are not
 * kept: both are 1, which a Named_Limit says the first time one is read. No `progress` or `complete` event is sent.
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
}
registerClassName(MovieLoaderInfo, 'LoaderInfo');

/** One per page: every display object of the movie gives the same object. */
export const movieLoaderInfo = new MovieLoaderInfo();
