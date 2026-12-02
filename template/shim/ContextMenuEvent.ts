import { Event, type EventDispatcher } from './events';

/**
 * flash.events.ContextMenuEvent: what a ContextMenu or a ContextMenuItem sends when the right-click menu opens or one
 * of its items is chosen. The type strings are the flash.events documentation values (neither read in Ruffle nor
 * measured).
 *
 * The Player shows no context menu, so it never makes one of these: a listener for either type is registered and
 * never called (Named_Limit `context-menu-not-dispatched`, raised by addEventListener). A script can still make one
 * and dispatch it.
 */
export class ContextMenuEvent extends Event {
  static readonly MENU_ITEM_SELECT = 'menuItemSelect';
  static readonly MENU_SELECT = 'menuSelect';
  /** The display object that was right-clicked. */
  mouseTarget: EventDispatcher | null;
  /** The display object whose `contextMenu` the menu is. */
  contextMenuOwner: EventDispatcher | null;
  isMouseTargetInaccessible = false;
  constructor(
    type: string,
    bubbles = false,
    cancelable = false,
    mouseTarget: EventDispatcher | null = null,
    contextMenuOwner: EventDispatcher | null = null,
  ) {
    super(type, bubbles, cancelable);
    this.mouseTarget = mouseTarget;
    this.contextMenuOwner = contextMenuOwner;
  }
  override clone(): Event {
    return new ContextMenuEvent(this.type, this.bubbles, this.cancelable, this.mouseTarget, this.contextMenuOwner);
  }
  override toString(): string {
    return this.formatToString('ContextMenuEvent', 'type', 'bubbles', 'cancelable', 'eventPhase', 'mouseTarget', 'contextMenuOwner');
  }
}
