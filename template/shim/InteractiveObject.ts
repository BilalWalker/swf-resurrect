import { registerClassName } from './classNames';
import { DisplayObject } from './DisplayObject';

/**
 * The base of every display object that takes mouse input: DisplayObjectContainer and TextField. Its own module and
 * it imports only DisplayObject and classNames, so Sprite.ts and TextField.ts can extend it without a module cycle
 * (D13; the same reason as containerOps.ts).
 */
export class InteractiveObject extends DisplayObject {
  /** False makes the object ignore the pointer: it is not a Hit_Target and the hit propagates to its parent. */
  get mouseEnabled(): boolean {
    return this.#mouseEnabled;
  }
  set mouseEnabled(v: boolean) {
    this.#mouseEnabled = v;
  }
  #mouseEnabled: boolean = true;
  /** Kept and read back. The right-click menu is the browser's, so it changes nothing. */
  get contextMenu(): object | null {
    return this.#contextMenu;
  }
  set contextMenu(v: object | null) {
    this.#contextMenu = v;
  }
  #contextMenu: object | null = null;
  /** Kept and read back; the tab key does not move the focus. */
  get tabEnabled(): boolean {
    return this.#tabEnabled;
  }
  set tabEnabled(v: boolean) {
    this.#tabEnabled = v;
  }
  #tabEnabled: boolean = false;
  get tabIndex(): number {
    return this.#tabIndex;
  }
  set tabIndex(v: number) {
    this.#tabIndex = v;
  }
  #tabIndex: number = -1;
  /** Kept and read back; `doubleClick` is not dispatched. */
  get doubleClickEnabled(): boolean {
    return this.#doubleClickEnabled;
  }
  set doubleClickEnabled(v: boolean) {
    this.#doubleClickEnabled = v;
  }
  #doubleClickEnabled: boolean = false;
  /** Kept and read back; no focus rectangle is drawn. */
  get focusRect(): boolean | null {
    return this.#focusRect;
  }
  set focusRect(v: boolean | null) {
    this.#focusRect = v;
  }
  #focusRect: boolean | null = null;
}
registerClassName(InteractiveObject, 'InteractiveObject');
