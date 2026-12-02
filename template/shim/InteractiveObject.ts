import { registerClassName } from './classNames';
import { DisplayObject } from './DisplayObject';

/**
 * The base of every display object that takes mouse input: DisplayObjectContainer and TextField. Its own module and
 * it imports only DisplayObject and classNames, so Sprite.ts and TextField.ts can extend it without a module cycle
 * (D13; the same reason as containerOps.ts).
 */
export class InteractiveObject extends DisplayObject {
  /** False makes the object ignore the pointer: it is not a Hit_Target and the hit propagates to its parent. */
  mouseEnabled = true;
  /** Kept and read back. The right-click menu is the browser's, so it changes nothing. */
  contextMenu: object | null = null;
  /** Kept and read back; the tab key does not move the focus. */
  tabEnabled = false;
  tabIndex = -1;
  /** Kept and read back; `doubleClick` is not dispatched. */
  doubleClickEnabled = false;
  /** Kept and read back; no focus rectangle is drawn. */
  focusRect: boolean | null = null;
}
registerClassName(InteractiveObject, 'InteractiveObject');
