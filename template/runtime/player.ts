import type { DisplayObject } from '../shim/DisplayObject';
import { Event, KeyboardEvent, MouseEvent } from '../shim/events';
import {
  attachChild,
  attachRoot,
  buildFrameOne,
  clipsPostOrder,
  clipsPreOrder,
  exitFrame,
  frameConstructed,
  registerClassName,
  renderPass,
  reportCaughtError,
  setCaughtErrorSink,
  setContextForConstructor,
  setPointerPosition,
  stopDragAll,
  updateDrag,
  stepTops,
  withButtonBuilder,
  withConstructionContext,
  defaultInstanceName,
  resetInstanceCounter,
  takeInstanceNumber,
  withoutDefaultName,
  type ClipCycle,
  type ClipHooks,
  type ConstructionContext,
} from '../shim/internal';
import { setTimeSource } from '../shim/utils';
import { InteractiveObject } from '../shim/InteractiveObject';
import { BitmapData, setDisplayRasterizer, type RasterizedPixels } from '../shim/BitmapData';
import { Bitmap } from '../shim/Bitmap';
import type { Matrix as ShimMatrix } from '../shim/Matrix';
import { movieLoaderInfo } from '../shim/movieInfo';
import { MovieClip } from '../shim/MovieClip';
import { hitOwnerOf, SimpleButton } from '../shim/SimpleButton';
import { DisplayObjectContainer, Sprite } from '../shim/Sprite';
import { isStage, Stage, type ParentNode } from '../shim/Stage';
import { TextField } from '../shim/TextField';
import { resetBroadcast } from './broadcast';
import type { NodeHandle, RenderBackend, ShapeBounds } from './backend';
import type { ShapeJson } from './shapeJson';
import type { Clock } from './clock';
import { computeClipLayout } from './clipLayout';
import { hasOffsets, stripAlphaAdd } from './colourMatrix';
import { constructorSite, messageOf, type ErrorSink } from './errorReport';
import { inspectStage, type Inspection } from './inspect';
import { bindTimerClock, runDueTimers } from './timers';
import { step, type ButtonEvent } from './buttonModel';
import { hitTestAll, resolveHitTarget, type TargetNode } from './hitTest';
import type { BitmapSymbol, ButtonSymbol, ColorTransform8, DisplayListEntry, SceneJson, SpriteSymbol, TextSymbol } from './scene';
import { symbolClassNames } from './scene';
import { ScriptQueue } from './scriptQueue';
import { isInputField, TextInput } from './textInput';
import { buildHitView, decomposeMatrix, NodeRegistry, ShapeObject } from './stageTree';

/** A class a symbol can be linked to: a clip class, or a class that extends SimpleButton for a button symbol. */
export type LinkedClass = new (...args: any[]) => Sprite | SimpleButton;

export interface PlayerOptions {
  scene: SceneJson;
  backend: RenderBackend;
  clock: Clock;
  classRegistry: Record<string, LinkedClass>;
  /** Result of loading all shapes. */
  shapeBounds: ReadonlyMap<number, ShapeBounds>;
  /** The parsed Shape_JSON per shape symbol, for getBounds and pixelsOverlap. Optional: a shape without one has bounds only. */
  shapes?: ReadonlyMap<number, ShapeJson>;
  /** The decoded image of each bitmap symbol (a directly placed bitmap), by symbol id. A symbol without one is transparent. */
  bitmapPixels?: ReadonlyMap<number, RasterizedPixels>;
  /** Most whole frame steps one update() may run; extra time is dropped. Default 5. */
  maxCatchUpFrames?: number;
  /** Receives each Caught_Error once (Requirement 25.5); absent: console.error. */
  onCaughtError?: ErrorSink;
}

/** A Hit_Target: a display object, or the Stage_Object when nothing is hit. */
export type PointerTarget = DisplayObject | Stage;

export interface PointerOutcome {
  /** Set when a Pressed_Target existed and the Hit_Target at release was another object. */
  releaseOutside: { pressed: PointerTarget; hit: PointerTarget } | null;
}

/**
 * What the ActionScript 1/2 runtime (`template/avm1`) needs from the Player: a call after each frame step and after each
 * pointer entry. An ActionScript 3 movie installs none, so its behaviour does not change.
 */
export interface Avm1PlayerHooks {
  /** After each frame step of `update()` (the timelines have advanced, exitFrame has been broadcast). */
  afterFrameStep(): void;
  /** After the text of an input field was changed by typing (the VARIABLE of the field is written). */
  textEdited?(field: TextField): void;
  /**
   * After a pointer entry has been dispatched, with its Hit_Target. `under` is every display object with a shape
   * under the pointer, topmost first: an ActionScript 1/2 movie picks the first button (or clip that acts as one)
   * among them, because there a shape that is no button does not take the mouse from a button below it.
   */
  pointer(kind: 'move' | 'down' | 'up', target: PointerTarget, under: readonly DisplayObject[]): void;
}

/** The grouping of one parent's children that `planClipGroups` computed. */
interface ClipPlan {
  groupOf: Map<DisplayObject, number>;
  maskOf: Map<DisplayObject, number>;
  memberCounts: number[];
  signature: string;
}

/** What `reconcileGrouped` built for one parent. */
interface GroupedLayout {
  children: DisplayObject[];
  signature: string;
  groupNodes: NodeHandle[];
  masks: DisplayObject[];
  /** A child was detached since the build; rebuild at the next reconcile. */
  stale: boolean;
}

const EPSILON_MS = 1e-9;
const DEFAULT_MAX_CATCH_UP = 5;
const ROOT_NAME = 'root1';

/**
 * A TargetNode view of a display object for `resolveHitTarget`. `parent` is the view of the parent container,
 * or the Stage_Object for the root. The flags are read live from the object.
 */
interface TargetView extends TargetNode<Stage> {
  readonly source: DisplayObjectContainer | DisplayObject;
}
function targetViewOf(o: DisplayObject, cache: Map<unknown, TargetView>): TargetView {
  const known = cache.get(o);
  if (known !== undefined) return known;
  const container = o instanceof DisplayObjectContainer ? o : null;
  // A hit-test state is not a child of its button, so the button names it (D-C3).
  const p = o._parent ?? hitOwnerOf(o) ?? null;
  const isButton = o instanceof SimpleButton;
  const view: TargetView = {
    source: o,
    parent: p === null || isStage(p) ? (p as Stage | null) : targetViewOf(p as DisplayObject, cache),
    // A button takes the hit like a container whose children do not take it (D-C5).
    isContainer: container !== null || isButton,
    interactiveLeaf: o instanceof TextField,
    mouseEnabled: container?.mouseEnabled ?? (o instanceof InteractiveObject ? o.mouseEnabled : true),
    mouseChildren: isButton ? false : (container?.mouseChildren ?? true),
  };
  cache.set(o, view);
  return view;
}

/** The code-drawn fills of o as a non-interactive leaf under o: a hit picks o like a shape would. */
function gfxLeafView(o: DisplayObject, cache: Map<unknown, TargetView>): TargetView {
  return { source: o, parent: targetViewOf(o, cache), isContainer: false, mouseEnabled: true, mouseChildren: true };
}

function isIdentityColor(ct: Readonly<ColorTransform8>): boolean {
  return ct[0] === 1 && ct[1] === 1 && ct[2] === 1 && ct[3] === 1 && ct[4] === 0 && ct[5] === 0 && ct[6] === 0 && ct[7] === 0;
}

/**
 * The blend mode of a placement: Scene_JSON `blendMode` (a Flash name; `hardlight` as flash.display.BlendMode has
 * it), 'normal' when the entry has none or there is no entry. Read by name: older Scene_JSON has no such field.
 */
function placedBlendMode(entry: DisplayListEntry | undefined): string {
  const mode = (entry as { blendMode?: unknown } | undefined)?.blendMode;
  return typeof mode === 'string' ? mode : 'normal';
}

export class Player {
  /** The Stage_Object: parent of the root, no backend node. Built before the root so root constructors can read stage. */
  readonly stage = new Stage();
  /** The root clip: a MovieClip, or a Sprite when the root symbol's class extends Sprite. */
  readonly root: Sprite;
  readonly frameIntervalMs: number;

  private readonly scene: SceneJson;
  private readonly backend: RenderBackend;
  private readonly clock: Clock;
  private readonly classRegistry: Record<string, LinkedClass>;
  private readonly maxCatchUp: number;
  private readonly scripts = new ScriptQueue();
  private readonly nodes = new NodeRegistry();
  private readonly hooks: ClipHooks;
  private readonly reportedMissing = new Set<number>();
  private readonly shapeBounds: ReadonlyMap<number, ShapeBounds>;
  private readonly shapes: ReadonlyMap<number, ShapeJson>;
  private readonly bitmapPixels: ReadonlyMap<number, RasterizedPixels>;
  private warnedSkew = false;
  /** Depth of frame-step, initial-build and cycle calls on the stack (design G7 guard). */
  private busyCount = 0;
  private readonly cycle: ClipCycle = ((player: Player): ClipCycle => ({
    get busy(): boolean {
      return player.busyCount > 0;
    },
    runGotoCycle: () => player.runGotoCycle(),
  }))(this);
  /** Backend container of the Stage_Object: holds the root node, then the nodes of the Stage children. */
  readonly stageNode!: NodeHandle;
  private lastNow: number;
  private accumulator = 0;
  private movieLoadEventsSent = false;
  private ticks = 0;

  constructor(options: PlayerOptions) {
    setCaughtErrorSink(options.onCaughtError ?? null);
    this.busyCount++;
    try {
      this.backend = options.backend;
      this.clock = options.clock;
      this.classRegistry = options.classRegistry;
      // Class names for toString come from the registry keys, never from constructor.name (D34).
      for (const [key, ctor] of Object.entries(options.classRegistry)) registerClassName(ctor, key);
      this.shapeBounds = options.shapeBounds;
      this.shapes = options.shapes ?? new Map();
      this.bitmapPixels = options.bitmapPixels ?? new Map();
      this.maxCatchUp = Math.max(1, options.maxCatchUpFrames ?? DEFAULT_MAX_CATCH_UP);
      this.frameIntervalMs = 1000 / options.scene.stage.frameRate;
      this.scene = this.withoutUnrenderableEntries(options.scene);
      this.hooks = {
        createChild: (entry) => this.createChild(entry),
        childAttached: (parent, child, index) => this.attach(parent, child, index),
        childDetached: (parent, child) => this.detach(parent, child),
        applyMatrix: (child, m) => this.applyMatrix(child, m),
        applyColorTransform: (child, ct) => this.applyColor(child, ct),
        entryUpdated: (child, entry) => {
          // A placement sets the blend mode when it has one or when it differs from the placement before it, so a
          // mode a script set is kept while the timeline does not change its own.
          const before = placedBlendMode(this.entries.get(child));
          const now = placedBlendMode(entry);
          if (now !== before) child.blendMode = now;
          this.entries.set(child, entry);
        },
        constructFrameOne: (mc) => this.constructFrameOne(mc),
      };
      this.stage.frameRate = options.scene.stage.frameRate;
      this.stage.stageWidth = options.scene.stage.width;
      this.stage.stageHeight = options.scene.stage.height;
      this.lastNow = this.clock.now();
      setTimeSource(() => this.clock.now());
      bindTimerClock(() => this.clock.now());

      const rootSymbol = this.scene.symbols[String(this.scene.rootSymbolId)];
      if (rootSymbol === undefined || rootSymbol.type !== 'sprite') {
        throw new Error(`Player: root symbol ${this.scene.rootSymbolId} is not a sprite`);
      }
      this.installScriptConstruction();
      setDisplayRasterizer((obj, m, w, h) => this.rasterize(obj, m, w, h));
      resetInstanceCounter();
      resetBroadcast();
      stopDragAll();
      // The root is named before frame 1 builds its children or runs any script (Requirement 8.3).
      this.root = this.createClip(this.scene.rootSymbolId, rootSymbol, 'root1');
      this.initialBuild();
      this.stageNode = this.backend.createContainer();
      this.syncAll();
    } finally {
      this.busyCount--;
    }
  }

  /** Goto_Extra_Cycle (design G7): frameConstructed, queued frame scripts, exitFrame. No enterFrame, no advance. */
  private runGotoCycle(): void {
    this.busyCount++;
    try {
      frameConstructed();
      this.scripts.drain();
      exitFrame();
    } finally {
      this.busyCount--;
    }
  }

  /**
   * Step 0 of the Reference_Trace (design G5b, reference/output.txt lines 1 to 12): after the whole
   * tree is built, `added` + `addedToStage` per clip children first, then `frameConstructed`
   * children first, then the frame-1 scripts root first. The first two are delivered at the target
   * only, with no bubbling (eventPhase 2), because Flash has not run the ancestors' constructors yet.
   * The exitFrame pass of tick 0 is run by the Replay (decision (b), Requirement 6.3), not here.
   */
  private initialBuild(): void {
    const post = clipsPostOrder(this.root);
    const atTarget = (o: DisplayObject, type: string): void => {
      const e = new Event(type);
      e.target = o;
      e.currentTarget = o;
      o._deliver(e);
    };
    for (const clip of post) {
      atTarget(clip, Event.ADDED);
      atTarget(clip, Event.ADDED_TO_STAGE);
    }
    frameConstructed();
    // Only MovieClips have frame scripts; a Sprite has one frame and none.
    for (const clip of clipsPreOrder(this.root)) {
      clip._frameOnePending = false;
      if (clip instanceof MovieClip) this.scripts.enqueue(clip, 1);
    }
    this.scripts.drain();
  }

  /** Backend node of the root clip alone, for the timeline-only page and tests. The adapter adds stageNode. */
  get rootNode(): NodeHandle {
    return this.nodes.nodeOf(this.root);
  }

  /** The tops of a frame step: the root, then the Stage children in index order (snapshot). */
  private tops(): Sprite[] {
    const tops: Sprite[] = [this.root];
    for (const c of this.stage._children.slice(1)) if (c instanceof Sprite) tops.push(c);
    return tops;
  }

  /** Reads the clock and runs whole frame steps. */
  update(): void {
    const now = this.clock.now();
    this.accumulator += Math.max(0, now - this.lastNow);
    this.lastNow = now;

    let steps = 0;
    this.busyCount++;
    try {
      while (this.accumulator >= this.frameIntervalMs - EPSILON_MS && steps < this.maxCatchUp) {
        this.accumulator -= this.frameIntervalMs;
        steps++;
        this.ticks++;
        stepTops(this.tops());
        exitFrame();
        if (!this.movieLoadEventsSent) {
          // The movie's loaderInfo reports it loaded once, after the first frame step (movieInfo.ts).
          this.movieLoadEventsSent = true;
          movieLoaderInfo._sendLoadEvents();
        }
        this.avm1Hooks?.afterFrameStep();
      }
    } finally {
      this.busyCount--;
    }
    if (this.accumulator >= this.frameIntervalMs - EPSILON_MS) {
      // Stalled for longer than the cap allows: drop the rest.
      this.accumulator %= this.frameIntervalMs;
    }
    if (this.accumulator < 0) this.accumulator = 0;
    // Timers fire after the frame steps of the tick (Requirement 22.8), outside the busy guard like input handlers.
    runDueTimers();
    this.syncAll();
  }

  /** Installs (or with null removes) the ActionScript 1/2 runtime's hooks; see `Avm1PlayerHooks`. */
  setAvm1Hooks(hooks: Avm1PlayerHooks | null): void {
    this.avm1Hooks = hooks;
  }
  /** Typing into input text fields: the focused field, characters and editing keys (see textInput.ts). */
  readonly textInput: TextInput = (() => {
    const t = new TextInput();
    t.onEdited = (f) => {
      this.avm1Hooks?.textEdited?.(f);
      this.syncAll();
    };
    // stage.focus = field from a script: an input field takes the typing, anything else takes it away. The caret is
    // drawn at the next synchronisation of the display list.
    this.stage._onFocus = (v) => t.focus(isInputField(v) ? v : null);
    return t;
  })();
  private avm1Hooks: Avm1PlayerHooks | null = null;
  /** The display objects with a shape under the pointer at the last pointer entry, topmost first (AVM1 hooks only). */
  private under: readonly DisplayObject[] = [];

  /** Read-only copies of the game state for Play_Tests (see inspect.ts). */
  inspect(): Inspection {
    return inspectStage(this.stage, this.ticks);
  }
  /** Last pointer position in stage coordinates; starts at (0, 0). */
  get pointer(): { x: number; y: number } {
    return { x: this.pointerX, y: this.pointerY };
  }

  /** Pointer moved: hover events, then `mouseMove` at the Hit_Target when the position changed. */
  dispatchMouseMove(x: number, y: number): void {
    if (this.avm1Hooks === null) {
      this.pointerEntry(x, y);
      return;
    }
    const target = this.pointerEntry(x, y, false);
    this.avm1Hooks.pointer('move', target, this.under);
    this.syncAll();
  }

  /** Button pressed: records the Pressed_Target and dispatches `mouseDown` at the Hit_Target. */
  dispatchMouseDown(x: number, y: number): void {
    const target = this.pointerEntry(x, y, false, true);
    // A press over an input field gives it the typing focus; a press anywhere else takes the focus away. In an
    // ActionScript 1/2 movie a clip that is no button does not take the mouse from a text field below it (Ruffle
    // mouse_pick_avm1 picks text fields), so the topmost input field under the pointer is taken.
    const field = isInputField(target) ? target : this.avm1Hooks !== null ? this.under.find(isInputField) : undefined;
    this.textInput.focus(field ?? null);
    if (!this.buttonDown) {
      this.buttonDown = true;
      this.pressed = target;
      this.feedButton(target, 'press');
      target.dispatchEvent(new MouseEvent(MouseEvent.MOUSE_DOWN));
    }
    this.avm1Hooks?.pointer('down', target, this.under);
    this.syncAll();
  }

  /**
   * Button released: hover events (the button counts as up), `mouseUp` at the Hit_Target, then `click` at the
   * Pressed_Target when it is the Hit_Target. Otherwise the Pressed_Target gets `releaseOutside` and the object now
   * under the pointer gets `rollOver` at once (Ruffle `player.rs`, read); the outcome names the pair.
   */
  dispatchMouseUp(x: number, y: number): PointerOutcome {
    const hoveredBefore = this.hovered;
    const target = this.pointerEntry(x, y, false, false);
    let outcome: PointerOutcome = { releaseOutside: null };
    if (this.buttonDown) {
      const pressed = this.pressed;
      this.buttonDown = false;
      this.pressed = null;
      target.dispatchEvent(new MouseEvent(MouseEvent.MOUSE_UP));
      if (pressed === target) {
        this.feedButton(target, 'release');
        target.dispatchEvent(new MouseEvent(MouseEvent.CLICK));
      }
      else if (pressed !== null) {
        outcome = { releaseOutside: { pressed, hit: target } };
        this.clipEvent('releaseOutside', pressed, null);
        // `from` is the object hovered before this release, as in Ruffle (it may equal the new one).
        if (target !== this.stage) this.clipEvent('rollOver', target as DisplayObject, hoveredBefore);
      }
    }
    this.avm1Hooks?.pointer('up', target, this.under);
    this.syncAll();
    return outcome;
  }

  /**
   * A key event (Requirement 5): a bubbling `KeyboardEvent` at `Stage.focus` when that is a display object on
   * the stage, otherwise at the Stage_Object. The one dispatch function of the browser listener, the Replay
   * runner and the Play_Tests. Each browser repeat is a further call with `KEY_DOWN`.
   */
  dispatchKey(type: typeof KeyboardEvent.KEY_DOWN | typeof KeyboardEvent.KEY_UP, keyCode: number): void {
    const focus = this.stage.focus;
    // A Stage_Object stored by the setter has no _onStage: the typeof check sends the key to the Stage.
    const onStage = focus !== null && typeof focus._onStage === 'function' && focus._onStage();
    const target = onStage ? focus : this.stage;
    target.dispatchEvent(new KeyboardEvent(type, true, false, keyCode));
    this.syncAll();
  }

  /** A click at a point: down then up. */
  dispatchClick(stageX: number, stageY: number): void {
    this.dispatchMouseDown(stageX, stageY);
    this.dispatchMouseUp(stageX, stageY);
  }

  /**
   * One hit test per entry; publishes a changed position, dispatches the hover events and then `mouseMove`
   * before the entry's own event. `down` is whether the button counts as held for the hover rule (a press counts
   * as held, a release as up). Returns the Hit_Target (the Stage_Object when no shape is hit).
   */
  private pointerEntry(x: number, y: number, sync = true, down = this.buttonDown): PointerTarget {
    const cache = new Map<unknown, TargetView>();
    // One hit view per top; the highest index is tried first and the root clip last (Requirement 7.6).
    let picked: TargetView | Stage = this.stage;
    const tops = this.tops();
    const under: DisplayObject[] = [];
    for (let i = tops.length - 1; i >= 0 && (picked === this.stage || this.avm1Hooks !== null); i--) {
      // A Stage child that is the mask of another object takes no hit, like a mask inside a clip.
      if (tops[i]!._maskOwner !== null) continue;
      const raw = hitTestAll(buildHitView(tops[i]!, (o) => this.maskObjects.has(o) || o._maskOwner !== null), x, y);
      const hits = raw.map((h) => (h.gfxOf !== undefined ? gfxLeafView(h.gfxOf, cache) : targetViewOf(h.source, cache)));
      const rootClip = this.root === tops[i] ? targetViewOf(this.root, cache) : null;
      // Only an ActionScript 1/2 movie reads the list; every top is walked for it, also below the picked one. Each
      // shape is resolved on its own, by the same rule as the Hit_Target, so a shape inside a button gives the button.
      if (this.avm1Hooks !== null) {
        for (const h of hits) {
          const one = resolveHitTarget([h], this.stage, rootClip);
          const obj = one === this.stage ? null : ((one as TargetView).source as DisplayObject);
          if (obj !== null && !under.includes(obj)) under.push(obj);
        }
      }
      if (picked !== this.stage) continue;
      picked = resolveHitTarget(hits, this.stage, rootClip);
    }
    this.under = under;
    const target = picked === this.stage ? this.stage : ((picked as TargetView).source as DisplayObjectContainer);
    const moved = x !== this.pointerX || y !== this.pointerY;
    if (moved) {
      this.pointerX = x;
      this.pointerY = y;
      setPointerPosition(x, y);
      updateDrag();
    }
    this.updateHover(target, down);
    if (moved) target.dispatchEvent(new MouseEvent(MouseEvent.MOUSE_MOVE));
    if (sync) this.syncAll();
    return target;
  }

  /**
   * Compares the Hit_Target with the previous one (`hovered`, null for the Stage_Object) and fires the roll events.
   * Ruffle `player.rs` `update_mouse_state` (read). Button up: roll out at the old, roll over at the new. Button
   * down (AVM2): a drag-out when the pressed object is the one left, a drag-over when it is the one entered, then the
   * same roll out and roll over. No event when the target is unchanged.
   */
  private updateHover(target: PointerTarget, down: boolean): void {
    const next = target === this.stage ? null : (target as DisplayObject);
    const cur = this.hovered;
    if (cur === next) return;
    this.hovered = next;
    if (down && this.pressed !== null && this.pressed !== this.stage) {
      const pressed = this.pressed as DisplayObject;
      if (pressed === cur) this.clipEvent('dragOut', pressed, next);
      else if (pressed === next) this.clipEvent('dragOver', pressed, cur);
    }
    if (cur !== null) this.clipEvent('rollOut', cur, next);
    if (next !== null) this.clipEvent('rollOver', next, cur);
  }

  /**
   * The one place a Ruffle `ClipEvent` for hover and release reaches script. Task 22.2 also feeds the button
   * state model from here. `other` is the object left (`rollOver`, `dragOver`) or entered (`rollOut`, `dragOut`);
   * null stands for the Stage_Object. In AVM2 `dragOut` and `rollOut` dispatch alike, as do `dragOver` and `rollOver`
   * (`interactive.rs` `event_dispatch_to_avm2`, read).
   */
  private clipEvent(kind: 'rollOver' | 'rollOut' | 'dragOver' | 'dragOut' | 'releaseOutside', obj: PointerTarget, other: DisplayObject | null): void {
    // The button state model sees the event first. The roll event that follows a drag event of the pressed button is not fed:
    // the drag event already set the state and the model has one target state per event (Ruffle's table).
    if (kind !== 'rollOver' && kind !== 'rollOut') this.feedButton(obj, kind);
    else if (obj !== this.pressed) this.feedButton(obj, kind);
    if (kind === 'releaseOutside') {
      obj.dispatchEvent(new MouseEvent('releaseOutside', true));
      return;
    }
    const out = kind === 'rollOut' || kind === 'dragOut';
    // The chain from obj up to, not including, the lowest common ancestor with the other object (the Stage_Object
    // when there is none): `rollOut` / `rollOver` go to each of them and do not bubble.
    const lca = this.lowestCommonAncestor(obj, other ?? this.stage);
    const rolls = (): void => {
      for (let p: DisplayObject | ParentNode | null = obj as DisplayObject; p !== null && p !== lca; p = p._parent) {
        p.dispatchEvent(new MouseEvent(out ? MouseEvent.ROLL_OUT : MouseEvent.ROLL_OVER, false));
      }
    };
    if (out) {
      obj.dispatchEvent(new MouseEvent(MouseEvent.MOUSE_OUT, true));
      rolls();
    } else {
      rolls();
      obj.dispatchEvent(new MouseEvent(MouseEvent.MOUSE_OVER, true));
    }
  }

  /** Feeds one event to the state model of a button and redraws it. A disabled button is inert (its state is kept). */
  private feedButton(obj: PointerTarget, event: ButtonEvent): void {
    if (!(obj instanceof SimpleButton) || !obj.enabled) return;
    obj._setState(step(obj._modelState, event));
  }

  /** Ruffle `lowest_common_ancestor`: the deepest object both chains share, or null when they share none. */
  private lowestCommonAncestor(a: PointerTarget, b: PointerTarget): DisplayObject | ParentNode | null {
    const chain = (o: PointerTarget): Array<DisplayObject | ParentNode> => {
      const out: Array<DisplayObject | ParentNode> = [];
      for (let p: DisplayObject | ParentNode | null = o as DisplayObject; p !== null; p = p._parent) out.push(p);
      return out.reverse();
    };
    const ca = chain(a);
    const cb = chain(b);
    let common: DisplayObject | ParentNode | null = null;
    for (let i = 0; i < ca.length && i < cb.length && ca[i] === cb[i]; i++) common = ca[i]!;
    return common;
  }

  /** The object under the pointer at the last entry; null when that was the Stage_Object. */
  private hovered: DisplayObject | null = null;
  private pointerX = 0;
  private pointerY = 0;
  private buttonDown = false;
  private pressed: PointerTarget | null = null;

  // ---- instance creation ----

  private createClip(symbolId: number, symbol: SpriteSymbol, instanceName?: string, named = instanceName !== undefined): Sprite {
    const ctx: ConstructionContext = {
      symbol,
      symbolId,
      scripts: this.scripts,
      hooks: this.hooks,
      cycle: this.cycle,
      named,
      instance: null,
    };
    // Only the root is created with an instance name; its parent is the Stage_Object, set before the constructor runs.
    if (instanceName !== undefined) ctx.rootParent = this.stage;
    let Cls: new () => Sprite = MovieClip;
    if (symbol.className !== undefined) {
      const linked = this.classRegistry[symbol.className];
      if (linked !== undefined) Cls = linked as new () => Sprite;
      else console.warn(`Player: class "${symbol.className}" is not in the registry; using MovieClip`);
    }
    // The Sprite constructor (MovieClip inherits it) registers the node and builds frame 1 (constructFrameOne), so the children are
    // created and bound before any code of `Cls` runs. Events and frame-1 scripts wait until the whole tree exists
    // (initialBuild, design G5b).
    try {
      return withConstructionContext(ctx, () => new Cls());
    } catch (thrown) {
      // A plain MovieClip has no class code to fail: a throw there is a defect of the runtime and escapes.
      if (Cls === MovieClip) throw thrown;
      const className = (symbol.className ?? Cls.name).split('.').pop() as string;
      reportCaughtError({ site: constructorSite(className), message: messageOf(thrown), className });
      // D27: the Sprite constructor set ctx.instance before the Construction_Bind, so a throw in a field initialiser
      // or in the derived body leaves the partial instance (children, timeline, scripts registered so far). A throw
      // before the base constructor completed leaves none: build the symbol again as a plain MovieClip.
      if (ctx.instance !== null) return ctx.instance;
      const fresh: ConstructionContext = { ...ctx, instance: null };
      return withConstructionContext(fresh, () => new MovieClip());
    }
  }

  /**
   * Called by the Sprite constructor (D24): registers the backend node, sets the root state for the root clip
   * (its parent is already the Stage_Object), then renders frame 1, which creates the children and exposes the named
   * ones. Nested children are created inside this call, so each child constructor ends before its parent's body.
   */
  private constructFrameOne(mc: Sprite): void {
    if (mc._parent === this.stage) {
      mc.name = ROOT_NAME;
      mc._isStageRoot = true;
      attachRoot(this.stage, mc);
    }
    this.nodes.register(mc, this.backend.createContainer());
    buildFrameOne(mc);
  }

  /**
   * D39: the map from each registered constructor to the id of the symbol whose className or classAliases hold its registry key, and the
   * provider for a Sprite constructor that runs with no ConstructionContext (`new Cls()` from script).
   */
  private installScriptConstruction(): void {
    const symbolOf = new Map<Function, number>();
    for (const [key, ctor] of Object.entries(this.classRegistry)) {
      for (const [id, sym] of Object.entries(this.scene.symbols)) {
        if (sym.type === 'sprite' && symbolClassNames(sym).includes(key)) symbolOf.set(ctor, Number(id));
      }
    }
    setContextForConstructor((newTarget) => {
      for (let c: unknown = newTarget; typeof c === 'function'; c = Object.getPrototypeOf(c)) {
        const id = symbolOf.get(c);
        if (id === undefined) continue;
        const symbol = this.scene.symbols[String(id)];
        if (symbol === undefined || symbol.type !== 'sprite') return null;
        return {
          symbol,
          symbolId: id,
          scripts: this.scripts,
          hooks: this.hooks,
          cycle: this.cycle,
          named: false,
          instance: null,
        };
      }
      return null;
    });
  }
  private createChild(entry: DisplayListEntry): DisplayObject {
    const symbol = this.scene.symbols[String(entry.symbolId)];
    if (symbol === undefined) throw new Error(`Player: unknown symbol ${entry.symbolId}`);
    if (symbol.type === 'sprite') return this.createClip(entry.symbolId, symbol, undefined, entry.name !== '');
    if (symbol.type === 'button') return this.createButton(symbol, entry.name !== '');
    if (symbol.type === 'text') return this.createTextField(symbol, entry.name !== '', true);
    if (symbol.type === 'bitmap') return this.createPlacedBitmap(entry.symbolId, symbol, entry.name !== '', true);
    const bounds = this.shapeBounds.get(entry.symbolId);
    if (bounds === undefined) throw new Error(`Player: no bounds for shape ${entry.symbolId}`);
    // An unnamed shape takes the next Default_Instance_Name here (Requirement 28.2); a named one takes none.
    const shape = withoutDefaultName(() => new ShapeObject(entry.symbolId, bounds, this.shapes.get(entry.symbolId) ?? null));
    if (entry.name === '') shape.name = defaultInstanceName(takeInstanceNumber());
    this.nodes.register(shape, this.backend.createShape(entry.symbolId));
    return shape;
  }

  /**
   * A bitmap character placed directly on a timeline (real-games design D41): a Bitmap with a BitmapData of its own,
   * the symbol's size, holding the decoded image. An image that was not decoded gives a transparent one. Unnamed, it
   * takes the next Default_Instance_Name, as a shape does. `drawn` false (a button's hit state) makes no backend node.
   */
  private createPlacedBitmap(symbolId: number, symbol: BitmapSymbol, named: boolean, drawn: boolean): Bitmap {
    const px = this.bitmapPixels.get(symbolId);
    const data = new BitmapData(symbol.width, symbol.height, true, 0);
    if (px !== undefined) {
      if (px.width === symbol.width && px.height === symbol.height) data._data?.set(px.data);
      else {
        // The file's size differs from the size the converter read: copy the part both have, row by row.
        const rows = Math.min(px.height, symbol.height);
        const row = Math.min(px.width, symbol.width) * 4;
        for (let y = 0; y < rows; y++) data._data?.set(px.data.subarray(y * px.width * 4, y * px.width * 4 + row), y * symbol.width * 4);
      }
    }
    const bitmap = withoutDefaultName(() => new Bitmap(data));
    if (!named) bitmap.name = defaultInstanceName(takeInstanceNumber());
    if (drawn) this.nodes.register(bitmap, this.backend.createContainer());
    return bitmap;
  }

  // ---- buttons (robustness design D-C1) ----

  /**
   * A button placement: the linked class when there is one, else SimpleButton. The states are built inside the
   * SimpleButton constructor (so before a linked class's own code runs), as clip children are for a Sprite.
   */
  private createButton(symbol: ButtonSymbol, named: boolean): SimpleButton {
    let Cls: new () => SimpleButton = SimpleButton;
    if (symbol.className !== undefined) {
      const linked = this.classRegistry[symbol.className];
      if (linked !== undefined) Cls = linked as new () => SimpleButton;
      else console.warn(`Player: class "${symbol.className}" is not in the registry; using SimpleButton`);
    }
    let made: SimpleButton | null = null;
    const build = (b: SimpleButton): void => {
      made = b;
      this.buildButton(b, symbol, named);
    };
    try {
      return withButtonBuilder(build, () => new Cls());
    } catch (thrown) {
      if (Cls === SimpleButton) throw thrown;
      const className = (symbol.className ?? Cls.name).split('.').pop() as string;
      reportCaughtError({ site: constructorSite(className), message: messageOf(thrown), className });
      // The states were built before the derived code ran, so a throw there leaves the partial instance.
      if (made !== null) return made;
      return withButtonBuilder(build, () => new SimpleButton());
    }
  }

  /**
   * Builds the four states of `button` from the symbol. Each is an unparented container of its entries; up, over and
   * down get backend nodes, and only the current one is made a child (SimpleButton._refresh), so the render list holds
   * one state. The hit state gets no node at all: it is never drawn. Entries keep no instance name and take no
   * Default_Instance_Name (a button's own placement takes one, before its states, like a clip).
   */
  private buildButton(button: SimpleButton, symbol: ButtonSymbol, named: boolean): void {
    if (!named) button.name = defaultInstanceName(takeInstanceNumber());
    this.nodes.register(button, this.backend.createContainer());
    const state = (list: readonly DisplayListEntry[], drawn: boolean): DisplayObjectContainer => {
      const container = new DisplayObjectContainer();
      if (drawn) this.nodes.register(container, this.backend.createContainer());
      for (const entry of list) {
        const child = this.createStateChild(entry, drawn);
        this.applyMatrix(child, entry.matrix);
        this.applyColor(child, entry.colorTransform);
        attachChild(container, child);
      }
      return container;
    };
    button.trackAsMenu = symbol.trackAsMenu;
    button.upState = state(symbol.states.up, true);
    button.overState = state(symbol.states.over, true);
    button.downState = state(symbol.states.down, true);
    button.hitTestState = state(symbol.states.hit, false);
  }

  /** A child of a button state. `drawn` false (the hit state) makes a shape with bounds and no backend node. */
  private createStateChild(entry: DisplayListEntry, drawn: boolean): DisplayObject {
    const symbol = this.scene.symbols[String(entry.symbolId)];
    if (symbol === undefined) throw new Error(`Player: unknown symbol ${entry.symbolId}`);
    if (symbol.type === 'sprite') return this.createClip(entry.symbolId, symbol, undefined, true);
    if (symbol.type === 'button') return this.createButton(symbol, true);
    if (symbol.type === 'text') return this.createTextField(symbol, true, drawn);
    if (symbol.type === 'bitmap') return this.createPlacedBitmap(entry.symbolId, symbol, true, drawn);
    const bounds = this.shapeBounds.get(entry.symbolId);
    if (bounds === undefined) throw new Error(`Player: no bounds for shape ${entry.symbolId}`);
    const shape = withoutDefaultName(() => new ShapeObject(entry.symbolId, bounds, this.shapes.get(entry.symbolId) ?? null));
    if (drawn) this.nodes.register(shape, this.backend.createShape(entry.symbolId));
    return shape;
  }

  /**
   * A text field placed from a DefineEditText symbol: a TextField with the symbol's box, initial text, colour and
   * layout. An unnamed placement takes the next Default_Instance_Name, as a shape does.
   */
  private createTextField(symbol: TextSymbol, named: boolean, drawn: boolean): TextField {
    const field = withoutDefaultName(() => new TextField());
    if (!named) field.name = defaultInstanceName(takeInstanceNumber());
    field.width = symbol.box.width;
    field.height = symbol.box.height;
    field._box = { x: symbol.box.x, y: symbol.box.y };
    field.text = symbol.text;
    field.textColor = symbol.color;
    field._size = symbol.size;
    field._align = symbol.align;
    field._font = symbol.font ?? '';
    field._multiline = symbol.multiline === true;
    field._wordWrap = symbol.wordWrap === true;
    field._html = symbol.html === true;
    field._input = symbol.input === true;
    field._variable = symbol.variable ?? '';
    field.selectable = symbol.selectable === true;
    if (drawn) this.nodes.register(field, this.backend.createContainer());
    return field;
  }

  // ---- hooks ----

  private attach(parent: DisplayObjectContainer, _child: DisplayObject, _index: number): void {
    // Rebuilds the node order from the shim child list, so scripted children stay above lower timeline ones.
    this.reconcile(parent);
  }

  /**
   * Makes the backend children of `parent` match `parent._children`: creates nodes for
   * children added by script, removes nodes of children removed by script, fixes order.
   */
  private reconcile(parent: ParentNode): void {
    const pNode = isStage(parent) ? this.stageNode : this.nodes.nodeOf(parent);
    if (pNode === undefined) return;
    const want = parent._children;
    const plan = this.planClipGroups(want);
    const grouped = this.layouts.get(parent);
    if (plan !== null) {
      this.reconcileGrouped(parent, pNode, want, plan, grouped);
      return;
    }
    if (grouped !== undefined) this.dissolveGroups(parent, pNode, grouped);
    const have = this.attachedOrder.get(parent) ?? [];
    if (have.length === want.length && have.every((c, i) => c === want[i])) return;
    for (const c of have) {
      if (want.includes(c)) continue;
      const n = this.nodes.nodeOf(c);
      if (n !== undefined) this.backend.removeChild(pNode, n);
    }
    want.forEach((c, i) => {
      let n = this.nodes.nodeOf(c);
      if (n === undefined) {
        n = this.backend.createContainer();
        this.nodes.register(c, n);
        this.backend.setTransform(n, { x: c.x, y: c.y, scaleX: c.scaleX, scaleY: c.scaleY, rotationDeg: c.rotation });
        this.backend.setAlpha(n, c.alpha);
        this.backend.setVisible(n, c.visible);
      }
      this.backend.addChildAt(pNode, n, i);
    });
    this.attachedOrder.set(parent, want.slice());
  }

  // ---- clip groups (breadth design section 5, D4) ----

  /** The entry last given to each timeline child (`ClipHooks.entryUpdated`); script-added children have none. */
  private readonly entries = new WeakMap<DisplayObject, DisplayListEntry>();
  /** Parents whose children are laid out in clip groups; absent for a parent with no mask placement. */
  private readonly layouts = new WeakMap<ParentNode, GroupedLayout>();
  /** The node that holds a child's node when that is a clip group instead of the parent's node. */
  private readonly holders = new WeakMap<DisplayObject, NodeHandle>();
  /** Mask placements: not hit targets (a mask layer is not one in Flash). */
  private readonly maskObjects = new WeakSet<DisplayObject>();

  /** The clip layout of `want`, or null when no child is a mask placement. Script-added children are ungrouped. */
  private planClipGroups(want: readonly DisplayObject[]): ClipPlan | null {
    const items: Array<{ depth: number; clipDepth?: number }> = [];
    const itemChild: DisplayObject[] = [];
    let anyMask = false;
    for (const c of want) {
      const e = this.entries.get(c);
      if (e === undefined) continue;
      items.push(e.clipDepth === undefined ? { depth: e.depth } : { depth: e.depth, clipDepth: e.clipDepth });
      itemChild.push(c);
      if (e.clipDepth !== undefined) anyMask = true;
    }
    if (!anyMask) return null;
    const layout = computeClipLayout(items);
    const groupOf = new Map<DisplayObject, number>();
    const maskOf = new Map<DisplayObject, number>();
    layout.groups.forEach((g, gi) => {
      maskOf.set(itemChild[g.maskIndex]!, gi);
      for (const m of g.memberIndices) groupOf.set(itemChild[m]!, gi);
    });
    const memberCounts = layout.groups.map((g) => g.memberIndices.length);
    const signature = want.map((c) => `${groupOf.get(c) ?? -1}:${maskOf.get(c) ?? -1}`).join(',');
    return { groupOf, maskOf, memberCounts, signature };
  }

  /**
   * Lays out `want` as the parent's node children: each child in order, a mask as a plain visible sibling, and one clip
   * group per mask range at the position of its first masked child (right after the mask when the range is empty).
   * Rebuilt whole when the children or the grouping change; the mask nodes keep following their frame matrix on their own.
   */
  private reconcileGrouped(
    parent: ParentNode,
    pNode: NodeHandle,
    want: readonly DisplayObject[],
    plan: ClipPlan,
    prev: GroupedLayout | undefined,
  ): void {
    if (
      prev !== undefined &&
      !prev.stale &&
      prev.signature === plan.signature &&
      prev.children.length === want.length &&
      prev.children.every((c, i) => c === want[i])
    ) {
      return;
    }
    if (prev !== undefined) this.dissolveGroups(parent, pNode, prev);
    for (const c of this.attachedOrder.get(parent) ?? []) {
      const n = this.nodes.nodeOf(c);
      if (n !== undefined) this.backend.removeChild(pNode, n);
    }
    const groupNodes = plan.memberCounts.map(() => this.backend.createClipGroup());
    const members = plan.memberCounts.map(() => 0);
    const placed = new Set<number>();
    const masks: DisplayObject[] = [];
    const maskNodes: NodeHandle[] = [];
    let top = 0;
    for (const c of want) {
      const n = this.nodeFor(c);
      const gi = plan.groupOf.get(c);
      if (gi !== undefined) {
        if (!placed.has(gi)) {
          placed.add(gi);
          this.backend.addChildAt(pNode, groupNodes[gi]!, top++);
        }
        this.backend.addChildAt(groupNodes[gi]!, n, members[gi]!++);
        this.holders.set(c, groupNodes[gi]!);
        continue;
      }
      this.backend.addChildAt(pNode, n, top++);
      this.holders.delete(c);
      const mi = plan.maskOf.get(c);
      if (mi === undefined) continue;
      masks.push(c);
      maskNodes[mi] = n;
      this.maskObjects.add(c);
      if (plan.memberCounts[mi] === 0) this.backend.addChildAt(pNode, groupNodes[mi]!, top++);
    }
    // The masks are in the scene graph now; a mask set earlier would see a detached node.
    groupNodes.forEach((g, gi) => this.backend.setMask(g, maskNodes[gi]!));
    this.attachedOrder.set(parent, want.slice());
    this.layouts.set(parent, { children: want.slice(), signature: plan.signature, groupNodes, masks, stale: false });
  }

  /** Takes the children out of their clip groups, removes the groups and returns the parent to a flat child list. */
  private dissolveGroups(parent: ParentNode, pNode: NodeHandle, layout: GroupedLayout): void {
    for (const c of layout.children) {
      const n = this.nodes.nodeOf(c);
      const holder = this.holders.get(c);
      if (n !== undefined) this.backend.removeChild(holder ?? pNode, n);
      this.holders.delete(c);
    }
    for (const g of layout.groupNodes) {
      this.backend.setMask(g, null);
      this.backend.removeChild(pNode, g);
      this.backend.destroyNode(g);
    }
    for (const m of layout.masks) this.maskObjects.delete(m);
    this.layouts.delete(parent);
    this.attachedOrder.set(parent, []);
  }

  /** The node of `c`, created for a child added by script. */
  private nodeFor(c: DisplayObject): NodeHandle {
    let n = this.nodes.nodeOf(c);
    if (n === undefined) {
      n = this.backend.createContainer();
      this.nodes.register(c, n);
      this.backend.setTransform(n, { x: c.x, y: c.y, scaleX: c.scaleX, scaleY: c.scaleY, rotationDeg: c.rotation });
      this.backend.setAlpha(n, c.alpha);
      this.backend.setVisible(n, c.visible);
    }
    return n;
  }

  /**
   * For BitmapData.draw of a display object: brings the nodes of its subtree up to date (it may be off the stage) and
   * has the backend render it through the matrix. Null when the backend cannot render.
   */
  private rasterize(obj: DisplayObject, m: ShimMatrix | null, width: number, height: number): RasterizedPixels | null {
    if (this.backend.rasterize === undefined) return null;
    const walk = (o: DisplayObject): void => {
      const kids = (o as Partial<DisplayObjectContainer>)._children;
      if (kids === undefined) return;
      this.reconcile(o as ParentNode);
      for (const k of [...kids]) walk(k);
    };
    this.nodeFor(obj);
    walk(obj);
    this.nodes.syncTree(this.backend, obj);
    const node = this.nodes.nodeOf(obj);
    if (node === undefined) return null;
    const matrix: [number, number, number, number, number, number] = m === null ? [1, 0, 0, 1, 0, 0] : [m.a, m.b, m.c, m.d, m.tx, m.ty];
    const data = this.backend.rasterize(node, matrix, width, height);
    return data === null ? null : { width, height, data };
  }

  /** Reconciles node lists for the whole tree, then pushes script-changed properties. */
  private syncAll(): void {
    // stage.invalidate(): the render listeners run first, so what they change is in this draw.
    renderPass();
    const walk = (o: DisplayObject | Stage): void => {
      const kids = (o as Partial<DisplayObjectContainer>)._children;
      if (kids === undefined) return;
      this.reconcile(o as ParentNode);
      for (const k of [...kids]) walk(k);
    };
    walk(this.stage);
    for (const top of this.stage._children) this.nodes.syncTree(this.backend, top);
  }

  private readonly attachedOrder = new WeakMap<ParentNode, DisplayObject[]>();

  /** Destroys the child's node; the backend releases the subtree below it with it. */
  private detach(parent: DisplayObjectContainer, child: DisplayObject): void {
    const p = this.nodes.nodeOf(parent);
    const c = this.nodes.nodeOf(child);
    const order = this.attachedOrder.get(parent);
    if (order !== undefined) this.attachedOrder.set(parent, order.filter((o) => o !== child));
    const layout = this.layouts.get(parent);
    if (layout !== undefined) {
      layout.children = layout.children.filter((o) => o !== child);
      layout.stale = true;
    }
    this.maskObjects.delete(child);
    if (c === undefined) return;
    const holder = this.holders.get(child);
    this.holders.delete(child);
    if (p !== undefined) this.backend.removeChild(holder ?? p, c);
    this.backend.destroyNode(c);
  }

  private applyMatrix(child: DisplayObject, m: DisplayListEntry['matrix']): void {
    const { t, skewed } = decomposeMatrix(m);
    if (skewed && !this.warnedSkew) {
      this.warnedSkew = true;
      console.warn('Player: a matrix with skew is approximated by scale and rotation');
    }
    this.nodes.applyTransform(this.backend, child, t);
  }

  private applyColor(child: DisplayObject, ct: DisplayListEntry['colorTransform']): void {
    const node = this.nodes.nodeOf(child);
    if (node === undefined) return;
    // Identity on a fresh node needs no call; a change back to identity is an explicit call from a later entry.
    if (isIdentityColor(ct) && !this.coloured.has(child)) return;
    this.coloured.add(child);
    if (hasOffsets(ct)) {
      // The alpha add term is stripped so the filter does not paint the box around the glyphs (design section 4, F16).
      this.backend.setColorOffset(node, stripAlphaAdd(ct));
      this.offsetFiltered.add(child);
      return;
    }
    if (this.offsetFiltered.delete(child)) this.backend.setColorOffset(node, null);
    this.backend.setColorMultiplier(node, ct[0], ct[1], ct[2], ct[3]);
  }

  private readonly coloured = new WeakSet<DisplayObject>();
  private readonly offsetFiltered = new WeakSet<DisplayObject>();

  // ---- scene preparation ----

  /**
   * Copy of the scene without entries that cannot be drawn: unknown symbols and
   * shapes with no bounds. Each missing shape is reported once.
   */
  private withoutUnrenderableEntries(scene: SceneJson): SceneJson {
    const symbols: SceneJson['symbols'] = {};
    for (const [key, sym] of Object.entries(scene.symbols)) {
      if (sym.type === 'shape' || sym.type === 'text' || sym.type === 'bitmap') {
        symbols[key] = sym;
        continue;
      }
      if (sym.type === 'button') {
        const keep = (list: DisplayListEntry[]): DisplayListEntry[] => list.filter((entry) => this.canRender(scene, entry));
        const { up, over, down, hit } = sym.states;
        symbols[key] = { ...sym, states: { up: keep(up), over: keep(over), down: keep(down), hit: keep(hit) } };
        continue;
      }
      symbols[key] = {
        ...sym,
        frames: sym.frames.map((frame) => frame.filter((entry) => this.canRender(scene, entry))),
      };
    }
    return { ...scene, symbols };
  }

  private canRender(scene: SceneJson, entry: DisplayListEntry): boolean {
    const target = scene.symbols[String(entry.symbolId)];
    if (target === undefined) return false;
    if (target.type === 'sprite' || target.type === 'button' || target.type === 'text' || target.type === 'bitmap') return true;
    if (this.shapeBounds.has(entry.symbolId)) return true;
    if (!this.reportedMissing.has(entry.symbolId)) {
      this.reportedMissing.add(entry.symbolId);
      this.backend.showError(`Shape asset ${target.file} is not loaded; entries using it are skipped`);
    }
    return false;
  }
}
