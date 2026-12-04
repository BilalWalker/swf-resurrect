---
inclusion: fileMatch
fileMatchPattern: ["template/**/*.ts", "src/convert/**/*.ts", "src/verify/**/*.ts", "test/unit/**/*.ts"]
---

# Flash behaviour the runtime must match

Loaded when you work on the runtime, the Shim, Convert or Verify. Every item was measured against
a reference trace or read in Ruffle's source at commit
`4a8d39661ed8aec97afee1504a4e33080da2efd0`, after a first reading that was wrong. Do not change
one of these from memory of how Flash "should" work: read the Ruffle source again or measure, and
say which you did. The spec that holds the evidence is named with each item.

## Display list and timeline

- **Children advance before their parent.** Frame advance walks the tree post-order; a root-first
  walk loses clicks in clickgoto (verify spec, task 18).
- **Named children exist before class code runs.** The `Sprite` constructor builds the frame 1
  children and assigns the named ones before the subclass constructor body and its field
  initialisers. Ruffle does this in `Sprite.as` via `constructChildren`. It is in `Sprite`, not
  `MovieClip`: a linked class that extends `Sprite` needs it too (breadth, Requirement 24).
- **Uninitialised fields are emitted with `declare`.** The target is ES2022, so a plain field
  declaration would overwrite a child that the base constructor already bound.
- **Instance names.** An unnamed object gets `instanceN` from one counter per player, starting at
  0, in depth-first creation order. The root takes a number and is then named `root1`. A named
  placement takes no number (breadth, Requirement 28).
- **Printing.** A display object prints as `[object ClassName]` from the registered class name,
  never `constructor.name` (a minified build would print mangled names).
- **A class prints as `[class Name]`.** `C.toString()`, `String(C)` and `"" + C` give `[class Name]` with the
  unqualified name. Games parse it: mario_crossover_3 `StringUtils.readClassData` cuts `[class BackgroundInfo_`
  (22 characters) and reads numbers from the rest. The translator writes the name as text in each class
  (real-games Task 79). Not read in Ruffle; shown by the game's own constant.

## Pointer events

- **A Shape is never an event target.** The target is an InteractiveObject. A container tries its
  interactive children first and its shapes second, so a shape above a clip does not hide the
  clip. The root clip is never the target; the Stage is. This is Ruffle `mouse_pick_avm2`
  (`core/src/display_object/movie_clip.rs`) and `Avm2MousePick::combine_with_parent`
  (`core/src/display_object/interactive.rs`); breadth, Requirement 29.2.
- **`mouseChildren = false`** makes the container the target for hits on its children.
  **`mouseEnabled = false`** passes the hit on to the parent.
- **Click needs the same target for press and release.** Press and release are separate events
  and can land in different ticks; a clip may swap its child shape in between and the click must
  still fire on the clip.

## Errors

- A constructor, frame script or listener that throws does not stop the movie. The error is
  reported to the error sink (`console.error` by default, never the trace), the next listener
  still runs, and a clip whose constructor threw stays on the display list (breadth,
  Requirement 25).
- Code that runs when a module is imported (static initialisers, top-level statements) cannot be
  caught this way. A class with any type error in such code is left out of the registry by Emit.

## FFDec and PixiJS facts

- SWF coordinates are twips: 20 per pixel.
- FFDec's shape SVG wraps the paths in `<g transform="matrix(1,0,0,1,tx,ty)">`. The paths are
  already in shape-origin coordinates. Convert removes the wrapper (`flattenSvgWrapper`) and keeps
  the origin in the Scene_JSON; the backend must not shift by the origin again (verify spec,
  task 17).
- PixiJS 8.22 `Graphics.svg()` ignores `transform`, `gradientTransform`, `spreadMethod`,
  `stop-opacity`, `<pattern>`, `<image>`, `<use>` and stroke caps and joins. Anything that needs
  them is drawn from Shape_JSON with the Graphics API instead (breadth design).
- A SWF may have no SymbolClass tag at all, and text, button and bitmap tags define character ids
  that placements refer to.
- One bitmap character can be linked to several classes: the compiler shares a character among `[Embed]` classes of
  the same image, and the SymbolClass tag lists one (id, name) pair for each. FFDec's image export then names the
  file `<id>.png`, without a class; with one class it writes `<id>_<qualified.Class>.png`. Each linked class takes
  the image. Evidence: mario_crossover_3's SymbolClass links character 1032 (DefineBitsLossless2, 501×332) to
  `BmdInfo_Enemy011` and `BmdInfo_Enemy000`, and FFDec writes `1032.png`. 101 of its character ids have more than one
  class (real-games Task 56).
- FFDec's XML names marked `UNVERIFIED` in `src/convert/ffdecXml.ts` must not be trusted without a
  dump that shows them. Use the `swf_find_tags` tool of the swf-inspector MCP server to look.

## Measuring

- A line break in a reference trace is a real `trace("")`. Only a reference with zero lines is an
  empty reference.
- A Ruffle `input.json` tick is one frame when the test has no `tick_rate`.
- Score floors only go up. Tolerance, reference files and golden translations do not change to
  make a number better. A sample under 100 names its cause in the report.
- AS3 `x as T` returns null on a mismatch. Since b8eedbc the translation gives null when `x` is no
  `C` for one class or interface name; primitive targets, Array, Object, Class, Function, Vector, XML
  and a class held in a local keep the plain cast (design D33, Requirement 27.3). The commit cites no
  Ruffle file and no measurement.
## Utility functions
- **`getTimer()` counts from Player construction.** It returns `floor(clock.now() - startTime)` from
  the Player clock. Neither read in Ruffle nor measured: it follows as3-coverage Requirement 12.4 and
  the design. Real Flash counts from the start of the runtime; with one movie per Player the two agree.
  Open: check Ruffle `core/src/avm2/globals/flash/utils.rs` (`getTimer`) and measure.
- **`getQualifiedClassName` uses the registry name.** Unqualified (`registerClassName` strips the package),
  so a packaged class returns `Name`, not Flash's `pkg::Name`. Neither read nor measured; an unregistered
  class gives the JavaScript function name (Requirement 12.3). Since 1611264 and 97f17ef a game class
  registered with `registerDefinitions` under a packaged name gives `pkg::Name`; Shim classes still give
  the short name. Neither read nor measured (O18 narrowed for game classes only).
## Events
- **Listener order follows priority; equal priorities keep insertion order; a repeat is ignored.**
  `addEventListener(type, listener, useCapture, priority, useWeakReference)` calls listeners by
  descending `priority` and, inside one priority, in the order added. A listener already present
  at any priority is not added again. Read in Ruffle `core/src/avm2/events.rs` at the commit named
  above: `DispatchList` holds a `FnvHashMap<type, BTreeMap<i32, Vec<EventHandler>>>`, dispatch
  iterates the `BTreeMap` with `.rev()`, and `add_event_listener` returns early when the handler is
  in any priority's `Vec`. Ruffle's handler identity includes `use_capture`; the Shim ignores
  capture (Named_Limit `useCapture-ignored`), so identity is the function alone. (as3-coverage,
  design D5, Requirement 6.)
- **`enterFrame`, `frameConstructed` and `exitFrame` are broadcast in registration order.** Each object
  that adds a listener for one of the three types goes to the end of that type's list the first time,
  and delivery walks the list: any display object and the Stage_Object take part, on the display list or
  not. A frame step is A advance (post-order, per top: the root, then each Stage child), B `enterFrame`,
  C `frameConstructed`, D frame scripts (root first), E `exitFrame`. Read again in Ruffle at the commit
  above: `core/src/avm2.rs` `register_broadcast_listener` (pushes a weak reference unless the same
  object is already in the bucket; ignores types outside `BROADCAST_WHITELIST`) and `broadcast_event`
  (loops over `0..len` taken before the loop, so a registration during delivery waits for the next
  event; drops only dead references afterwards). Read earlier and not read again here: `core/src/frame_lifecycle.rs`,
  `core/src/display_object/stage.rs`. The Shim differs in one point: it drops an object whose listeners
  are all removed, so a later registration goes to the end (as3-coverage Open_Item O3). Code:
  `runtime/broadcast.ts`, `shim/internal.ts` `stepTops`. Existing samples keep their scores (children
  register before their parents, so the order equals the old post-order there): measured before and after
  for all ten committed samples (as3-coverage task 10.3).
- **Hit_Target over Stage children.** One hit view per top; tops are tried from the highest index down,
  the root clip last. Only the root clip is never a target (`resolveHitTarget(hits, stage, rootClip)`);
  a Stage child can be. Follows the rule above (Ruffle `mouse_pick_avm2`); the cross-top order is the
  display order of the Stage's children, not read separately in Ruffle.

## Keyboard
- **Key events go to `Stage.focus` when it is a display object on the stage, else to the Stage; they
  bubble; each browser repeat is a further `keyDown`.** `Player.dispatchKey` is the one dispatch
  function. Follows as3-coverage Requirement 5 and design D4; the target rule was not read in Ruffle.
  The Ruffle test injector sends one `KeyDown` per entry and no repeat (design, "Keyboard path").
- **Flash key codes come from the physical key (`event.code`)**: `KeyA`..`KeyZ` 65..90, `Digit0`..`Digit9`
  48..57, arrows 37..40, Enter 13, Escape 27, Space 32; `keyCode` only for an unknown `code`.
  Measured (task 8.4, `test/e2e/keyCodes.e2e.test.ts`, headless Chromium, Playwright key presses):
  for the 14 codes the games read (13, 27, 32, 37, 38, 39, 40, 65, 67, 68, 83, 87, 88, 90) the
  browser `keyCode` and `flashKeyCode` both equal the table. This proves a US layout only (Open_Item O7).
- **Inside an iframe the emitted page gets keys after a click in the frame.** Measured in
  `test/e2e/keyboardIframe.e2e.test.ts` (sandbox="allow-scripts", host never calls `iframe.focus()`).
  Open_Item: web UI parent should call `iframe.focus()` on load (`web/client/src/result.ts`); passed to
  the web owner, not changed here.

## Name resolution (translation)
- **A bare identifier in an instance method resolves to an inherited instance member before a
  same-named static.** Two passes: every instance member along the chain (translated classes, then the
  Shim chain), then the statics. A static method still resolves to the static. Evidence: the scope order
  (innermost scope first, so the instance `this` scope before the class static scope) was read in Ruffle
  `core/src/avm2/scope.rs` (`ScopeChain::find` iterates `scopes.iter().skip(1).rev()`) at the commit
  named above. That `this` is pushed above the class scope is AVM2 convention and was NOT read or
  measured: Open_Item O4, to be confirmed by the `entity_game` Play_Test. Code:
  `src/translate/memberTables.ts` `lookupMember`. Scores before and after (task 12, `--verify`):
  `entity_game` Overall_Match 100.00 / Trace_Score not-compared / 18 type errors in both;
  `clickgoto` 100.00 / 100.00 / 0 in both. The 18 errors are unchanged in count; the six
  `Game.stage` statements now emit `this.stage`.

## Dictionary
- **`Dictionary` keys objects and functions by identity, strings and numbers by value; `weakKeys` is ignored.**
  Built on `Map` (SameValueZero). Neither read in Ruffle nor measured: it follows as3-coverage
  Requirement 13 and design D10. Open_Item (task 30): read `core/src/avm2/object/dictionary_object.rs` at the
  commit above, and check that a string key and a number key of the same text stay two entries (Flash uses
  strict equality for non-string keys). `Dictionary.set` returns the value, so an assignment used as an
  expression keeps its value. The index syntax on a typed receiver is rewritten by the translator
  (`src/translate/rewrite.ts`), also when the Dictionary is reached through `[index]` steps on a
  `Vector.<Dictionary>` or `.field` steps on a class of the program (`v[i][k]`, Task 69); `for (k in d)`
  and `for each` over a Dictionary are not handled.

## Graphics
- **A fill still open at the end of the commands is drawn, and `drawPath` with only a line style stays an
  open stroke.** Flash fills at render time, so `beginFill` without `endFill` still shows the shape; a path
  drawn with `lineStyle` and no `beginFill` is not closed. Evidence: neither read in Ruffle nor measured
  against Flash (the local `.work/ruffle-src` copy was empty at task 15); it follows as3-coverage
  Requirements 14.5 and 14.6 and design D11. Open_Item (task 30): read Ruffle `core/src/drawing.rs` at the
  commit above (pending fill closed in the render pass). Code: `template/runtime/graphicsPlan.ts`.
- **Line thickness scales with the object (default `LineScaleMode.NORMAL`); graphics draw below the
  object's children.** Evidence for Flash: neither read nor measured (Requirement 14.7, 14.8; Open_Item for
  task 30). What was measured is our runtime only: `test/e2e/graphics.e2e.test.ts` (headless Chromium,
  PixiBackend) shows a 4 pixel line in a sprite scaled by 2 covering 8 rows and a timeline child drawn over
  the parent's circle. Lines use round caps and joins (Flash default, not read); `lineStyle` arguments after
  `color` are ignored (Named_Limit `lineStyle-args`).

## Scenes and labels
- **currentLabel is the nearest label at or before currentFrame, not the label of the exact frame.** Null before
  the first label. Neither read in Ruffle nor measured (`.work/ruffle-src` was empty at task 24, and no cheap
  Playwright measurement against the installed web player was made): it follows as3-coverage Requirement 21.1 and
  design D17 (`get_current_label` / `current_label()`), which cite Ruffle `movie_clip.rs` from an earlier
  reading. Not verified. Code: `template/shim/timelineLookup.ts` `nearestLabel`.
- **currentFrame is scene-relative; 	otalFrames is not.** `frame - firstFrame + 1` of the scene that holds the
  frame. Neither read nor measured here; not verified. One scene at frame 1 gives the old value.
- **gotoAndStop(frame, scene) / gotoAndPlay: a number is added to the start of the named scene, or of the
  current scene when none is named; a label is global; an unknown scene throws ArgumentError** (also when
  `frame` is a label). Neither read nor measured here; not verified (Open_Item for task 30).
  Code: `timelineLookup.ts` `resolveGotoTarget`. An out-of-range number still warns and leaves the clip alone.
- **Scene_JSON ormatVersion 3 carries scenes on the root** (`DefineSceneAndFrameLabelDataTag`: `sceneOffsets`
  0-based, `sceneNames`; FFDec 26.4.0, seen in the spacer dump). The reader accepts 2 and 3; version 2 reads as one
  scene `Scene 1` at frame 1. The writer always writes 3.

## Bounds and collision
- **`getBounds` of an empty clip is the zero rectangle; a target space other than the object is the box of the
  transformed box.** Read in Ruffle `core/src/avm2/globals/flash/display/display_object.rs` (`get_dobj_bounds`
  returns `Rectangle::ZERO` for invalid bounds) in an earlier session and recorded in the as3-coverage design. Neither
  re-read here (`.work/ruffle-src` is empty) nor measured against the installed web player (a SWF with an empty
  clip and a `getBounds` call needs an AS3 compiler that the repository does not have): Open_Item for task 30.
  Code: `template/shim/bounds.ts` `contentBounds`. Graphics and text boxes are not counted (Named_Limit
  `getBounds-content-ignored`).
- **`pixelsOverlap` ignores `visible` of the two objects and counts a fill of any alpha.** The Flash route draws the
  source with `ColorTransform(1,1,1,1,255,-255,-255,255)`, so the alpha offset makes every drawn fill opaque; a
  partial-alpha fill counts. Reasoned from the `PhysicEngine.as` source, not measured. Whether `BitmapData.draw`
  skips an invisible child of the source was neither read nor measured (Open_Item O5, task 30); no hitbox symbol of
  `spacer` has an invisible child (26.4). Strokes are not counted (Flash counts them): the hitbox shapes of
  `spacer` carry 1 to 2 pixel strokes, so overlaps start about one pixel later than in Flash.
  Code: `template/runtime/overlap.ts`.

## Timer
- **Timers fire from the Player clock, after the frame steps of `Player.update`, at `clock.now()`.** Rules read
  in Ruffle earlier (design "Timer"), not re-read here (`.work/ruffle-src` was empty at task 25): an interval
  below 10 ms is scheduled at 10 ms (`MIN_INTERVAL`) and `delay` reads back unchanged; a timer fires only when
  `tick_time < cur_time` strictly and its next due time is the old one plus the interval; one update fires at
  most 10 times (`MAX_TICKS`, counted over all timers; the model has one timer); `update_timers` runs after the
  frame loop; `start()` on a timer whose `currentCount >= repeatCount > 0` fires once and then completes;
  `TIMER_COMPLETE` is dispatched after `running` is false; `new Timer` with a negative or non-finite delay
  throws `RangeError` (error 2066). Files named in the design: `core/src/timer.rs`,
  `core/src/avm2/globals/flash/utils/Timer.as`, `core/src/player.rs`.
- **Not read, chosen by us (not verified):** setting `delay` on a running Timer restarts the interval and keeps
  `currentCount`; lowering `repeatCount` to at most `currentCount` stops a running Timer without an event; a
  `TIMER` listener that stops the Timer suppresses `TIMER_COMPLETE` for that tick; timers tie-break by
  creation order. Code: `template/runtime/timers.ts`, `template/shim/Timer.ts`.

## Play_Test findings (as3-coverage task 31, spacer)
- **A clip whose enterFrame code removes it on its last frame is never seen on that frame between ticks.** Phase A moves
  the Fly to `destroyedComplete` (frame 51 of 51), the `enterFrame` of `Main` runs `Fly.animateDeath` (stop, `die()`)
  and `LevelScene.removeFly` takes it off the Stage in the same tick. The last snapshot shows frame 50; the next shows
  no Fly of that name. Measured in our runtime only (Node and Chromium Play_Tests); follows from the frame step order
  above, not compared with Flash or Ruffle.
- **Keys reach the emitted page with no click.** Playwright key presses on the top-level `?play=1` page start the spacer
  level without any pointer event (the window listener of `main.ts`, canvas focused on load). Measured in headless
  Chromium (`test/e2e/spacerPlay.chromium.test.ts`). Ruffle needed a click on the player first; that is Ruffle's
  focus rule, not one we copy. Inside an iframe the rule above still applies.
- **`width` / `height` of a Sprite or MovieClip are the box of its transformed content box in the parent space.** Own
  scale and rotation included, 0 for empty content; graphics and text boxes not counted. Neither read in Ruffle nor
  measured against Flash: AS3 documentation behaviour, chosen so `spacer`'s border clamp works. Setting them on a
  content-sized object (container or shape) calls `setContentSize` (`template/shim/bounds.ts`, commit d454386): it solves
  for the scale of the same axis so the getter returns the request. The scale is unchanged for empty content, a 90 or 180
  degree rotation where the axis term is 0, a request below the other axis' contribution, or a non-finite request.
  Neither read in Ruffle nor measured against Flash (O24).
- **`inspect()` `label` is the label on the exact absolute frame; `frame` is scene-relative.** Ours, not Flash's.

## Buttons (robustness task 21.1)
- **State-change table, hit rule.** RollOver to Over, RollOut to Up, Press to Down, Release to Over, ReleaseOutside to
  Up, MouseUpInside to Up, DragOut to Over, DragOver to Down; each event has one target state whatever the old state is.
  The hit region is the shapes of the current state container united with the hit container; with no hit records the
  current state's shapes serve; a pointer event inside a button targets the button (`mouseChildren` false). Evidence:
  read in Ruffle `avm2_button.rs` (`mouse_pick_avm2`) and `player.rs` at `4a8d396` by the robustness design (F4,
  D-C2, D-C3, D-C5); not re-read in task 21.1 (`.work/ruffle-src` is empty). Not measured. Code:
  `template/runtime/buttonModel.ts`.
- **Disabled rule.** A button with `enabled` false ignores every event except key presses (and so does one with
  `visible` false); it is still the pick result, so it hides what lies under it. Evidence: read in Ruffle
  `avm2_button.rs` (`filter_clip_event`) at `4a8d396` by the robustness design; not re-read in task 21.2
  (`.work/ruffle-src` is empty). Not measured. Code: `template/shim/SimpleButton.ts` `dispatchEvent` drops every
  `MouseEvent` while disabled, for the button and so for its parents too (a disabled button hands nothing up).
  The `visible` part is not implemented: an invisible button is not hit (the hit test skips it), which has the same effect.
- **Disabled-button state reset (Open_Item O10).** Ruffle only ignores events; whether `set_enabled` puts the state back
  to Up was NOT read and NOT measured. We choose (design D-C6, not Flash): a disabled button draws its up state, the
  state the model had is kept, and `enabled = true` shows that state again. Label: neither. Code: `SimpleButton._drawnState`.
  To close it, read `set_enabled` in `avm2_button.rs`.
- **Release-outside rule.** `ReleaseOutside` goes to the pressed object, and the object now under the pointer gets
  `RollOver` at once. Evidence: read in Ruffle `player.rs` at `4a8d396` by the robustness design; not re-read and not
  measured. Task 21.2 has no code for it: `Player.dispatchMouseUp` still only reports the pair
  (`PointerOutcome.releaseOutside`); the events and the state change come with task 22.1 and 22.2.
- **What a button draws (task 21.2).** The render list of a button holds one object, the current state; the other states and
  the hit state are not parented. The hit state has no backend node and is never drawn. A button placement takes the
  placement transform of any symbol, and its state container sits at identity inside it. Evidence: the design's reading
  of `avm2_button.rs` (only the current state child is parented, the hit area never is); ours-only for the Player code,
  measured on the FakeBackend in `test/unit/buttonNodes.test.ts`, not compared with Flash. A button state child takes no
  Default_Instance_Name (ours, not Flash's). A clip inside a button state is built but its timeline does not advance
  (the frame walk stops at a button): a limit of task 21.2, not read in Ruffle.

## Hover and roll events (robustness task 22.1)
- **Evidence: read in Ruffle at `4a8d396`** (Open_Item O9 closed). `.work/ruffle-src` held an empty git repo; task 22.1 fetched
  only `core/src/display_object/interactive.rs` and `core/src/player.rs` from raw.githubusercontent.com at that commit
  (read for evidence, gitignored, not a dependency). Not measured against Flash or a running Ruffle.
- **`mouseOver` and `mouseOut` bubble; `rollOver` and `rollOut` do not.** `interactive.rs` `event_dispatch_to_avm2`: `mouseOut`
  and `mouseOver` are built with `bubbles = true`, `rollOut` and `rollOver` with `false`.
- **Roll events are dispatched at every object of a chain, not bubbled.** `RollOut { to }`: `mouseOut` at the object, then
  `rollOut` at the object and each parent up to, not including, `lowest_common_ancestor(object, to)` (the Stage when `to` is none).
  `RollOver { from }`: `rollOver` at the same kind of chain first, then `mouseOver` at the object. So the order is out then roll for
  leaving and roll then over for entering. Moving from a child to its parent gives the child `rollOut` and the parent no `rollOut`.
- **`DragOut` and `DragOver` dispatch exactly like `RollOut` and `RollOver`** in AVM2 (one match arm each). `player.rs`
  `update_mouse_state`, button held and the hovered object changed: `DragOut` at the pressed object when it is the one left,
  `DragOver` when it is the one entered, then `RollOut` at the old and `RollOver` at the new (AVM2 only). So the pressed object
  gets `mouseOut` and `rollOut` twice on a drag-out and `rollOver` and `mouseOver` twice on a drag-over. We copy that; it is
  what the source does, not a measured Flash result.
- **Release outside.** `ReleaseOutside` (AS3 type `releaseOutside`, bubbling) goes to the pressed object, then `RollOver` to the
  object now hovered with `from` = the object hovered before the update. When that is the same object (the usual case, the
  roll events already fired during the drag) the chain is empty: only `mouseOver` fires. Release inside: `MouseUpInside`
  (`mouseUp`) at the hovered object, then `Release` (`click`) at the pressed one.
- **Order against `mouseMove`: Ruffle differs from our task and design.** In `update_mouse_state` the list starts with
  `MouseMoveInside` (the target's `mouseMove`) and the roll events follow, so Ruffle runs the target's `mouseMove` first (the
  Stage-level move runs even earlier in `handle_input_event`). Design D-C4 and task 22.1 say hover events come before
  `mouseMove`; the Player does that (`pointerEntry`: `updateHover`, then `mouseMove`). Open: the owner decides whether to
  match Ruffle; the change is moving one line.
- **Hover is recomputed on every pointer entry** (move, press, release); Ruffle skips it on a tick with no input. The
  Hit_Target is the Stage_Object (no hovered object) outside any interactive object; no event is sent to the Stage for it.
  Not read: pointer leaving the canvas (no event in our Player). Code: `template/runtime/player.ts` `updateHover`, `clipEvent`.

- **Button state from events (task 22.2).** The Player feeds `rollOver`, `rollOut`, `dragOver`, `dragOut`, `press`, `release` and `releaseOutside` into `buttonModel.step` for the button hit, from `clipEvent` and the press and release paths, and `click` follows `release` on the same Pressed_Target. The roll event that follows a drag event of the pressed button is not fed (the model has one target state per event, so `dragOut` then `rollOut` would give up instead of over). A disabled button is skipped. Ours-only (`test/unit/playerButtons.test.ts`, Property 25 through the Player); the skipped roll feed is our choice, not read. A click moves the state before the release, so the hit region of a button whose states differ in place follows the state at each event: tests of the region use the first hover entry.

## Evidence register (as3-coverage task 30)
One list of every Flash behaviour added in the spec, with its label. `read` = read in Ruffle at commit
`4a8d396` (a note says when it was not re-read in task 30; `.work/ruffle-src` is empty and nothing is
downloaded); `measured` = a test or run on this machine; `ours-only` = measured on our runtime, not compared with
Flash or Ruffle; `neither` = reasoned, AS3 documentation, or chosen by us. The open ones are in the Open_Items table
of `.kiro/specs/as3-coverage/design.md` (O-numbers below). Task 30 checked that earlier tasks had already added
broadcast order, Timer, `currentLabel`, scene `currentFrame` and `goto`, `getBounds`, listener order and scope order
above; nothing was missing.

| Behaviour | Label | Open_Item |
|---|---|---|
| Listener order: descending priority, insertion order inside a priority, repeat ignored | read (`events.rs`) | none |
| Broadcast order for `enterFrame`, `frameConstructed`, `exitFrame`; registration during delivery waits | read (`avm2.rs`, re-read); `frame_lifecycle.rs`, `stage.rs` read earlier | O12 |
| Ten sample scores unchanged after the broadcast change | measured | O11 |
| Shim prunes an object with no listener; Ruffle keeps the position | read | O3 |
| Scope search order, innermost first | read (`scope.rs`) | none |
| `this` above the class scope | neither | O4 |
| Hit target: a Shape is never a target, root clip never | read (`mouse_pick_avm2`) | none |
| Timer: 10 ms floor, 10 ticks per update, strict `<`, `delay` unchanged, count-zero restart, RangeError 2066 | read earlier, not re-read | O15 |
| Timer: `delay` setter, `repeatCount` setter, stop inside listener, tie-break, MAX_TICKS over several timers | neither | O23 |
| `getBounds` of an empty clip is the zero rectangle | read earlier, not re-read, not measured | O13 |
| `BitmapData.draw` of an invisible source root; `pixelsOverlap` ignores `visible` | read earlier (root), not re-read | O14 |
| `BitmapData.draw` of an invisible child | neither | O5 |
| `pixelsOverlap` alpha and strokes | neither | O8, O27 |
| Packaged override `a/b/Cls.ts` replaces `a.b.Cls` in Emit | measured (`test/unit/emit.test.ts`, run in task 30) | O16 |
| Key codes for the 14 codes the games read, US layout | measured (Chromium) | O7 |
| Key target: `Stage.focus` else Stage; bubbling; repeats; `Stage.focus` typed as a display object | neither | O25 |
| Ruffle key format for the injector | read earlier (`automation.rs`), not re-read | O26 |
| Keys reach the iframe only after a click; top-level page needs no click | measured (Chromium) | O32 |
| `getTimer()` origin | neither | O17 |
| `getQualifiedClassName` unqualified | neither | O18 |
| `Dictionary` key semantics | neither | O19 |
| Even-odd against non-zero fill; self-intersecting polygons | ours-only | O20 |
| Open fill drawn, open stroke, line scale, graphics below children, round caps | ours-only | O21 |
| Nearest-label `currentLabel`, scene-relative `currentFrame`, scene `goto` | neither (design D17 cites an earlier read) | O22 |
| Container width and height from content; setters via `setContentSize` (scale solved per axis, unchanged in the degenerate cases above) | neither | O24 |
| Static `DefineEditText` (wasStatic and readOnly) drawn as shapes from FFDec's text SVG (Block D); HUD digits compared by eye in `.work` screenshots against Ruffle; text-metrics limit stays | measured by eye | none |
| Removal on the last frame is not seen between ticks (Play_Test) | ours-only | O31 |
| `inspect()` label and frame fields | neither (ours, not Flash's) | none |
| Button state-change table and hit rule (current state union hit state; a hit inside targets the button) | read by the design (`avm2_button.rs`, `mouse_pick_avm2`), not re-read in task 21.1 | none |
| Disabled button ignores every event but key presses | read by the design (`filter_clip_event`), not re-read in task 21.2 | none |
| Disabled button draws Up and keeps the model's state for `enabled = true` | neither (design D-C6) | O10 |
| Release outside: `ReleaseOutside` to the pressed object, `RollOver` to the object now under the pointer | read (`player.rs`, re-read in task 22.1; code in the Player, `releaseOutside` event and `rollOver`) | none |
| `mouseOver` and `mouseOut` bubble, `rollOver` and `rollOut` do not (chain up to the common ancestor); drag-out and drag-over dispatch like roll events | read (`interactive.rs`, `player.rs`, task 22.1) | O9 closed |
| Hover events before `mouseMove` (task and design) against Ruffle's `mouseMove` first | read; our order differs on purpose (task text) | owner to decide |
| Only the current state is parented; the hit state has no node; a button state child takes no Default_Instance_Name | ours-only (FakeBackend, `test/unit/buttonNodes.test.ts`) | none |
| A clip inside a button state does not advance | ours-only | none |
| Ruffle ran `spacer` after a click on the player; `entity_game` loaded and did not advance; Input_Script not replayed | measured | O9 |
| Runtime Named_Limits reach reports only from the Node replay (and the `spacer` Play_Test run) | ours-only | O28 |
| `spacer` Overall_Match 100 does not see dynamic text; Infobar digits missing in the screenshot | ours-only | O29, O30 |

Measured in task 30: only the packaged override, by running `test/unit/emit.test.ts` (24 tests pass, including the
recursive override walk and the planned replacement of `a.b.Cls`). Nothing was run against Ruffle in task 30.

## Point (robustness task 15.1)
- **`flash.geom.Point` formulas.** Evidence: read in Ruffle `core/src/avm2/globals/flash/geom/Point.as` at `4a8d396`
  by the robustness design (section "Point"); not re-read in task 15.1 (`.work/ruffle-src` is empty). Not measured
  against Flash. Code: `template/shim/Point.ts`.
  - `length` = `sqrt(x*x + y*y)`; `toString()` = `(x=1, y=2)`; `equals` is `==` on both fields.
  - `normalize(t)`: when `length > 0`, scale by `t / length`; a point of length 0 is unchanged.
  - `distance(a, b)` = `b.subtract(a).length`.
  - `interpolate(a, b, f)` = `(b.x - (b.x - a.x) * f, b.y - (b.y - a.y) * f)`, so `f = 1` gives `a` and `f = 0` gives `b`.
  - `polar(len, angle)` = `(len * cos(angle), len * sin(angle))`.
  - `offset`, `copyFrom`, `setTo` assign in place.

## Classes created by name (robustness task 31.2, design D-E2)
- **`getDefinitionByName` finds any class whose ABC has run, by its qualified name.** Read in Ruffle at `4a8d396`:
  `core/src/avm2/globals/flash/utils.rs` `get_definition_by_name` (fetched from raw.githubusercontent.com in task 31.1, read
  for evidence, not kept) looks the string up in the caller's application domain (`get_defined_value_handling_vector`);
  `core/src/display_object/movie_clip.rs` `run_abc_and_symbol_tags` (lines 4324 to 4440, from the frame run at line 1453 and
  from goto at line 1760) runs a frame's DoABC and SymbolClass tags the first time the frame runs, so `nextFrame()` makes
  the classes of frame 2 resolvable before the caller's next line. Not measured against Flash or a running Ruffle.
- **What we do.** Translate reaches a class whose qualified name (`pkg.Name` or `pkg::Name`) equals a string literal, or a
  `+` concatenation of literals, in a reached class (`src/translate/classNameLiterals.ts`); a name built at run time or read
  from data is not followed and the class stays not considered. `classes.ts` registers every emitted class that is not
  omitted when an emitted class calls `getDefinitionByName`. Ours, not Ruffle's, in one point: the registry is filled
  before the Player is constructed, so a lookup before the frame that links the class succeeds where Ruffle throws `#1065`
  (task 31.3 tests the preloader pattern).
- **`nextFrame()` goes to the next frame and stops; `framesLoaded` is the frame count (task 31.3).** Read in Ruffle at `4a8d396`: `movie_clip.rs` `next_frame` (line 840: only when the current frame is below the frame count, goto with stop) and `frames_loaded` (line 3355: `cur_preload_frame - 1`, the frame count once preloaded; a local file is). Ours: `framesLoaded` always equals `totalFrames`; a clip of several scenes moves within its scene. The goto runs at once, so the main class of the next frame can be looked up on the next line. Not measured against Flash. Code: `template/shim/MovieClip.ts`.
- **Lookup by name is not gated by frame (Open_Item, task 31.3).** Ruffle runs a frame's SymbolClass pairs when the frame first runs, so a lookup on frame 1 of a class linked in frame 2 throws `#1065`; ours succeeds because `registerDefinitions` runs before the Player is constructed. Scene_JSON does not hold the frame of a SymbolClass pair, so gating would need a Convert and format change for a case no known file hits (the preloaders look up after `nextFrame()`). Kept; recorded in design D-E2. Known difference tested in `test/unit/preloaderPattern.test.ts`.

## Event and Keyboard constants (robustness task 33.2)
- **`Event.COMPLETE` is `complete`, `SOUND_COMPLETE` `soundComplete`, `ACTIVATE` `activate`, `DEACTIVATE` `deactivate`; `Keyboard.TAB` is 9.** Evidence: neither read in Ruffle nor measured; the values are the `flash.events.Event` and `flash.ui.Keyboard` documentation. The Shim dispatches none of the four events, so a listener stays silent. Code: `template/shim/events.ts`, `template/shim/Keyboard.ts`.

## Loading (Stream 5)
- **`URLLoader` and `Loader` read the project's own side files only.** A relative URL resolves against `files/` (`template/runtime/localUrl.ts`); another host, a scheme, a root-relative path or `..` above `files/` is refused with `securityError` (#2048) and never fetched. Ours, not Flash's (Flash loads from other hosts after a policy check). Since 32de787 a loader with no `securityError` listener gets `ioError` instead (#2032 URLLoader, #2035 Loader); our choice, not read in Ruffle and not measured.
- **Event order.** `URLLoader`: `open`, one `progress` with the whole size, `complete`; a missing file `open` then `ioError` (#2032). `Loader` (on `contentLoaderInfo`): `open`, `progress`, `init`, `complete`; missing #2035, unknown type or child SWF #2124. Events come after `load` returns, when the fetch settles (not at a frame boundary). From the AS3 documentation; neither read in Ruffle nor measured. `httpStatus` is not dispatched; binary data is a Uint8Array (no ByteArray). Code: `template/shim/URLLoader.ts`, `Loader.ts`.
- **URLVariables.** `+` is a space, a pair without `=` throws #2101, a repeated name becomes an array. Neither read nor measured.

## ActionScript 1/2 runtime (since 2026-11-30)
Evidence for these is a Ruffle avm1 reference test (its `output.txt`, recorded from Flash) that passes after the
change, or Ruffle source read, as named in the commit body. A test name in brackets is that evidence. Code:
`template/avm1/`. Not re-read here.
- **`for..in` visits the newest property first, inherited names before own ones.** An object literal is made last to
  first, so it reads in written order; a clip's named children follow its variables, last placed first; `addProperty`
  properties are enumerable. JavaScript lists integer keys first, so `array_enumerate` still differs
  (`new_object_enumerate`, `prototype_enumerate`, `stage_object_enumerate`, `enumerate`; c580362). XML namespace lookup
  reads attributes in written order (`xml_namespaces`; ead5738).
- **`==` of two NaN numbers is true**, also through `valueOf`; a string that reads as NaN is not equal to NaN. SWF 4
  `Equals` keeps NaN unequal (`equals2_swf5/6/7`, `equals_swf4_alt`; 07365a7). **`===` of two NaN is true too**
  (`strictly_equals`, `strictequals_swf6`; 72c9ce8).
- **SWF 4 operators are numeric.** `+` adds, `==` compares numbers (a string reads as its leading decimal number, 0
  without one; the right side is read first), a boolean prints as 1 or 0. FFDec's word actions (`add`, `eq`, `lt`...)
  compare and join as strings; `and` and `or` read both operands and give a boolean (`add_swf4`, `equals_swf4_alt`,
  `lessthan_swf4_alt`, `logical_ops_swf4`, `swf4_actions_bool`, `swf4_bool`; 58b5543).
- **`ASSetPropFlags`** keeps `(old & ~clear) | set`: 1 dont-enumerate, 2 dont-delete, 4 read-only (a write keeps the
  value without an error), and version flags 128, 1024, 4096, 8192, 16384 (SWF 6, 7, 8, 9, 10 on) and 256 (SWF 6 only);
  only null means every name (`as_set_prop_flags`, `as_set_prop_flags_version_swf6..9`; 795be0d).
- **`delete` of a name that is not there gives false** (`object_properties`; fc8c296).
- **A string with trailing whitespace reads as NaN**; only leading whitespace is skipped (`is_finite`; a818aa4).
- **From SWF 6 a leading-0 string of octal digits is octal; octal and `0x` hex keep the low 32 bits, signed, before the
  sign.** SWF 5 unchanged (`swf5/6/7_global_funcs`; bcb7f86).
- **`isNaN()` and `isFinite()` with no argument read NaN; `Boolean()` gives undefined** (`swf5/6/7_global_funcs`,
  `is_finite_swf6`; 1c28c51).
- **An object with no `toString` to call prints `[type Object]`.** `_global` has no prototype; `Object()` called as a
  function gives such a bare object; an object with no primitive value equals null and undefined (`issue_768`,
  `object_function`, `global_is_bare`; 82506c0). Setting `__proto__` to undefined or null removes the prototype
  (`equals2_swf7`; 7585d22).
- **Arrays print each hole as undefined and read only own elements; `Array(-1)` is no error** (`global_array`,
  `array_properties`, `array_prototyping`, `array_constructor`; 6209737). An explicit `join()` still prints JavaScript's way.
- **An uncaught AVM1 throw writes `Warning: Uncaught exception, <value>` to the trace** (`uncaught_exception`,
  `uncaught_exception_bubbled`; bd9bc6a).
- **`trace` ends a line at each carriage return** (`trace`; d635b3e).
- **`createEmptyMovieClip` reads its depth as a 32-bit integer and wraps it; `attachMovie` keeps its range check**
  (`create_empty_movie_clip`, `attach_movie`; be0d721). The global form of `duplicateMovieClip` carries a 16384 the
  compiler added to the depth, which the runtime takes off (`duplicate_movie_clip`; 21a4645).
- **The root clip gets its load event**, after its first frame's script and the tree that frame built (`root_onload`;
  6816e1f).
- **`tellTarget`**: `""` is the clip itself; a target not found is the root for a computed `GotoFrame2`, while a plain
  `Play`, `Stop` or `GotoFrame` does nothing without a target (`tell_target_invalid`, `tell_target_invalid_swf6`,
  `issue_9885`, `set_variable_scope`; 4d1e5c7, d423271).
- **In SWF 6 the variable `this` in any case is the timeline clip**, also inside a function and a `with`
  (`this_swf6`, `this_swf7`; 2bf525f). `this_swf5` still differs.
- **`call(frame)` runs that frame's script at once** (`call`; 723a1d1).
- **`Math` converts its arguments the AVM1 way**: the first two always, in order; a missing argument is NaN;
  `min()` and `max()` are Infinity and -Infinity; `pow` of 1 is 1, and -1 to an infinite power is -1
  (`math_swf7`, `math_min_max`; 52c0b16).
- **`with(undefined)` and `with(null)` skip their body** (`with`; 5e1edf9).
- **A top-level `var x;` defines `x` as undefined when no scope has it** (`define_local`; ff2d7b9).
- **`Object.watch` and `unwatch`**: the watcher gets `(name, old, new, userData)` and its result is stored; a second
  watch replaces it; delete keeps the watch (`watch`; e609583).
- **XML and XMLNode** parse leniently and follow the node rules each named in the code; 26 of 33 `xml*` tests give
  their output (`xml_to_string`, `xml_ignore_white`, `xml_reparenting` on the scoreboard; 74bf531).
- **`flash.geom.Point`, `ColorTransform`, `Rectangle`, `Matrix`** follow Flash's own ActionScript read for read: the AVM1
  `+` (string fields join), AVM1 comparisons, inner calls looked up on the object, arguments read last to first
  (`point`, `color_transform`, `rectangle`, `matrix`; 36d47c7, 9934f88, 7d01178, 85f53b4). `matrix` still differs at an
  explicit `Array.join`.
- **`getBytesTotal()` and `getBytesLoaded()` of the root are the header FileLength** (uncompressed) (`get_bytes_total`,
  first two lines; 7f4066e). Any other clip still gives 1.
- **A getter or setter given alone gets an empty function for the other half.** `addProperty` refuses a getter that is
  not a function (`add_property`), and the bytecode of the file that showed it has `DefineFunction "" 0 {}` (f9b3585).
- **`addListener` of a listener already there keeps one entry** (`mouse_listeners`; a981ce8). That it keeps its place is
  Ruffle `as_broadcaster.rs` as remembered, not re-read. **A broadcaster whose `_listeners` is not an array throws
  nothing**: `addListener` gives true, `removeListener` and `broadcastMessage` false (Ruffle `as_broadcaster`; 593bab9).
- **Only a button, a clip in button mode or a text field takes the mouse.** Anything else is passed over; the pick goes
  from the root down and stops at the first clip in button mode, so a button inside it never gets the mouse; a clip
  with `enabled = false` is passed over. Read in Ruffle `mouse_pick_avm1` (76b53fa, 57d9e1b, 499b3de).

## AS3 Shim and Runtime (since 2026-11-30)
- **The movie's LoaderInfo sends `init` and `complete` after the first frame step.** Ruffle does so for the root (named
  in the code comment of 53df637; the Ruffle file is not named). The `progress` before them, with both counts 1, is ours.
- **`flash.geom.Matrix` and `ColorTransform` (AS3)** use the formulas of the AS1/2 classes above, which pass Ruffle's
  avm1 `matrix` and `color_transform` tests. The AS3 classes were not measured. A matrix with determinant 0 inverts to
  the identity (6163c11).
- **From the AS3 documentation, not read in Ruffle and not measured:** `blendMode` outside `BlendMode` throws
  ArgumentError #2008 (e06885d); `restrict` ranges, `^` and `\` (8bc9eb7); `Stage.quality` reads back in upper case,
  and the `ContextMenuEvent` type strings (ba489fc); `Loader.loadBytes` of null throws TypeError #2007 and of empty bytes
  ArgumentError #2004 (1bc7932); `Namespace` takes `()`, `(uri)`, `(namespace)` or `(prefix, uri)` and is its URI as a
  string (43f716e); the defaults of `LoaderContext` (82c3db0), `Microphone` (muted, `activityLevel` -1; 2dff278) and
  `SoundLoaderContext` (1000, false; efeff46); while `hitArea` is set the sprite's own content and children take no hit
  (our reading; 0203bc6).

## Not yet verified (from commits since 2026-11-30)
Each item below is in the code, but its commit names no Ruffle file, no Ruffle test, no Adobe document and no
measurement, or says the value is ours. Read in Ruffle or measure before relying on it.
- AVM1 names match without case below SWF 7 (plain object properties keep case); Flash's own case table is not copied (2663299).
- AVM1 `keyPress:<code>` maps the SWF CondKeyPress codes to Flash key codes; a letter fires whatever its case (d8ef56b).
- AVM1 number printing takes the exponent from the number rounded to 15 digits (599266a).
- A bare `play()`, `stop()`, `gotoAndStop()` and the like is the SWF action on the current clip, never a name look-up (b44597f).
- A frame with clip actions of its own for a depth places a new instance there (407f6d0).
- A pop from an empty AVM1 stack is undefined (081614a).
- AVM1 `Sound` plays nothing and completes one frame step after `start` (ours; 492d71d).
- Text field `VARIABLE` binding: an undefined variable takes the field text first, then the field shows the variable (44cc7d2).
- Typing: Enter adds `\r` only in a multiline field; key events still go out while a field has the typing (499b3de).
- `SharedObject.getLocal` data kept per name and path, written on flush and on unload; invalid names give null (a7c162b).
- AS2 `super.m()` in a class without `extends` is a look-up on `Object.prototype` (c34d887).
- An AS2 cast `C(x)` of a class of the file gives `x` when it is a `C`, else null (CastOp, seen in one file's bytecode; 7f188d4).
- A timeline call inside `with` goes to the first `with` object that has the method (one file's bytecode; 158ff07).
- A call of a path string `"../:play"()` calls the function of that clip with the clip as `this` (7a44848).
- `AsBroadcaster.initialize` takes a function (a class) as well as an object (18ea6ed).
- `LoadVars` and `loadVariables`: delivery at a later frame step, `+` is a space, names newest first in `toString` (bef909a).
- `DisplayObject.root` is null for a detached object; an object on the Stage outside the root gives null where Flash gives the Stage (e7732f1).
- `root` and `stage` are set in a timeline child's constructor; `parent` stays null there (9f3bc17).
- The movie's `loaderInfo.url` is `file:///movie.swf` (ours; a6e585a). `stage.loaderInfo` is the movie's (f59fa0d).
- `flash.system.Capabilities` values are chosen by us (d9a7361).
- `Matrix3D`, `Vector3D` and `transform.perspectiveProjection` layout, from the AS3 reference as remembered (72c352d).
- `ByteArray` read and write rules, from the AS3 reference as remembered (44b2b48); `EOFError` extends `IOError`, bad zlib data is IOError #2058 (fb5c9e9).
- Child-order methods throw RangeError for a bad index and ArgumentError for a non-child; `addChildAt` of a child already there sends no event (ours; 5f5d740).
- `MovieClip.scenes` and `currentScene`: labels counted from the start of their scene (d98ae1b).
- `ApplicationDomain`: every domain reads one registry; `currentDomain.parentDomain` is null where Flash gives the system domain (ed08811).
- `MouseEvent.stageX` and `stageY` are the pointer at creation; `localX` and `localY` are read from the target (97310ce).
- `textHeight` is lines times 1.2 of the font size; a script gradient is drawn in its first colour (ours; 92b44c7).
- The AS3 constant classes (`StageQuality`, `BlendMode`, ...) hold "Flash's values", no source named (616741e).
- Filter defaults, from the AS3 reference as remembered (4b52cbb).
- `gotoAndStop(frame, null)` means no scene (3ce37c6).
- `for..in` on a Shim display object lists only dynamic properties (3a95af2).
- `Stage.stage` is the Stage (922b176); `Stage.localToGlobal` and `globalToLocal` give the same point (6d9c7ce).
- `localToGlobal` and `globalToLocal` use the concatenated matrix; a zero scale gives (0, 0) (ours; 24ddc3d).
- `startDrag` and `stopDrag`: one sprite at a time, position in the parent's space, held inside `bounds` (f302eeb).
- `preventDefault` marks only a cancelable event (58f2d1d).
- `Stage.invalidate`: one `render` pass before the next draw, a call inside a render listener is dropped; an object off the display list hears `render` too (343320a).
- `currentFrameLabel` is the label on the current frame, else null (3d16953).
- `DisplayObject.mask` clips to the mask's filled area; one owner per mask; a mask off the display list does not clip (def73a9).
- Drawing and measuring use the stored scale, not an overridden `scaleX` getter (1841fb3).
- A timeline shape is hit only where it has fill or stroke; caps and joins not modelled (ours; f76a802).
- A clip the timeline creates after the first build runs its frame-1 script, parents first (ea99352).
- `BitmapData`: size limits (#2015), `draw` ignores the source's own transform, alpha and visibility (b12a9b8, 2b6ea58).
- `beginBitmapFill` ends the open fill; null bitmap is TypeError #2007; drawn as one averaged colour (ours; b699230).
- `IOErrorEvent` and `SecurityErrorEvent` extend `ErrorEvent`; no `uncaughtError` is dispatched (b1e52c3).
- `flash.utils.Proxy` base methods throw IllegalOperationError; the error numbers are from memory (65ec648).
- Translation: `new Number()`, `new Boolean()`, `new String()`, `new int()`, `new uint()` give the primitive (3446c87).
- Translation: a value stored into an `int` or `uint` slot is coerced (66591d8); `x is int` and `x is uint` test the integer range (f52a061).
- Translation: `C(x)` casts in call form give the operand; the TypeError of a mismatch is not carried over (bcf5be6).
- Translation: constant field initialisers exist before `super()` runs (57fd774, design D42).
- Translation: AS3 runs every instance field initialiser before the class's `super()` call. A fresh-collection initialiser (`= new Dictionary()`, `= []`, `= {}`, `new Array`, `new Vector.<T>`, a plain Dictionary subclass) is now created on the first read or write through a prototype accessor, so a base constructor that calls an override sees it (design D42 as amended, owner decision 14, real-games Task 76). Other computed initialisers still run after `super()` returns.
- Translation: a constructor's statements before `super()` run first in AS3, and the base constructors then read the fields those statements wrote (mario_crossover_3 `Bass` sets `inheritedForceShortClassName` for the `CustomMovieClip` constructor). The translator shows such a field to the base constructors through a per-field stack and a prototype accessor, and assigns it after the call; a base constructor's own write of an inherited field wins, as in AS3 (Requirement 18.6 as amended, owner decision 15, real-games Task 80).
- Translation: when a statement before `super()` needs `this` (a method call, or `this` passed as a value), JavaScript cannot run it before the call. The statements before it still run first, and it and every statement after it run after the call, in their order (mario_crossover_3 `SubMc`: `parChar` and `charNum` are set first, `addSubMc(this)` runs after the base constructor; in Flash it runs before). Requirement 18.6 as amended, owner decision 18, real-games Task 81.
- Translation: a static initialiser runs when the class is first used (8a0ab80).
- Translation: local function declarations are hoisted (9f25ee9); in static code a function expression's `this` is the receiver of the call (82c6189).
- Translation: every `[Embed]` asset class is compiled into the movie whether or not code names it (f30339d).
- Translation: `for each (v in o)` and `for (k in o)` over null or undefined walk nothing and throw nothing; the emitted `for…of` walks `o ?? []` (bloonstd4 reads a null Array this way in enterFrame; real-games Task 49). Read the hasnext2 opcode in Ruffle to confirm.
- Translation: a statement in a class body (outside any method, such as `VEC.push(x);` between static fields) runs with the static initialisers, in source order, when the class is first used. The emitter puts it in `__clinit` after the statics declared before it. Evidence: mario_crossover_3 `BmdInfo` sets `drawingBoardEnemyBmc = BMC_VEC[BMC_VEC.length - 1].clone()` right after a `BMC_VEC.push(...)`, so the game relies on that order (real-games Task 54). Read the class initialiser (cinit) that the compiler builds in Ruffle or in the AVM2 overview to confirm.
- Translation: `describeType(cls)` gives `<type name="pkg::Cls" base="Class" isDynamic="true" isFinal="true" isStatic="true">` with `<extendsClass type="Class"/>`, `<extendsClass type="Object"/>` and one `<constant name="N" type="T"/>` per public static constant; `describeType(instance)` lists the public instance constants of the class and its bases instead. Only public members are listed. Type names use the `pkg::Name` form. Evidence: mario_crossover_3 `Enum.initEnum` reads `describeType(cls).constant` and `@name` and checks the constant's class against the enum class, so it expects these shapes (real-games Task 55). Not checked against Flash: the order of the `constant` entries (we give source order), the full set of attributes, and the parts left out (`variable`, `method`, `accessor`, `metadata`, `factory`).
- Translation: an E4X attribute stored into a slot declared `String` (`e._name = c.@name`) is stored as its text, not as an XMLList (AVM2 coerces on the store). The translator writes `String(...)` for `= x.@a` into a String field or local (real-games Task 55). Other E4X values stored into String slots, and returns, are not converted yet.
- Translation: `new Vector.<T>(length, fixed)` makes a Vector of `length` elements (the argument is converted to uint), each the default value of T: 0 for int, uint and Number, false for Boolean, null for every other type. The translator writes `new Array<T>(length).fill(default)`. A JS `new Array(n, true)` is the two elements `[n, true]`, which mario_crossover_3 hit in `GraphicsManager.__clinit` with `new Vector.<Array>(Character.NUM_CHARACTERS, true)` (real-games Task 57). `fixed = true` is not enforced: Flash throws a RangeError when the length of a fixed Vector changes or when an index past the end is written; ours grows. Evidence: the AS3 reference as remembered, and the game's code, which writes `CHAR_INFO_VEC[n]` and expects an empty slot. Read the Vector constructor in Ruffle to confirm.
- `Array.sortOn`: the option values 1, 2, 4, 8, 16; fields are compared as strings unless `NUMERIC`; an options array whose length differs from the names is ignored; `UNIQUESORT` gives 0 and changes nothing when two elements are equal in every field; `RETURNINDEXEDARRAY` gives the indices and changes nothing (AS3 documentation as remembered, not read in Ruffle, not measured). Ours: with an options array, `UNIQUESORT` and `RETURNINDEXEDARRAY` are read from the first value; equal elements keep their order; a `NUMERIC` field that is not a number sorts last (`template/shim/arrayExt.ts`).
- `EventDispatcher.willTrigger(type)` is true when the object or an ancestor on the display list has a listener for the type; capture listeners are not kept apart, because the Shim has no capture phase (AS3 documentation as remembered, not read in Ruffle, not measured; `template/shim/events.ts`).
- `DisplayObject.hitTestObject(obj)` compares the two bounding boxes in stage coordinates; boxes that only touch do not hit; an object without content hits nothing; `null` throws TypeError #2007 (AS3 documentation as remembered for the box rule; the touching case and the error number are ours; not read in Ruffle, not measured). Code-drawn graphics and text are outside the box, as in `getBounds` here. `cacheAsBitmap` is stored only; Flash also reads it back as true while the object has filters, which is not done (`template/shim/DisplayObject.ts`).
- `DisplayObject.hitTestPoint(x, y, shapeFlag)` takes stage coordinates and tests the bounding box; which edges count as inside is ours; `shapeFlag` true tests the drawn shape in Flash and the box here (Named_Limit `hitTestPoint-shapeFlag-box`). AS3 documentation as remembered, not read in Ruffle, not measured (`template/shim/DisplayObject.ts`).
- Translation: `describeType(cls)` also has one `<accessor name="n" access="readonly|writeonly|readwrite" type="T" declaredBy="pkg::Cls"/>` per public static accessor of the class, a getter and a setter of one name being one entry with `access="readwrite"`. Its `type` is the getter's return type, else the setter's parameter type. Evidence: mario_crossover_3 `GameSettingsValues.initiate` throws "cannot initiate" when `describeType(GameSettingsValues)..accessor` is empty and reads only `@name`; `Cheats.setUpCheats` reads `@name` of each accessor of its get/set pairs (real-games Task 63). Not checked against Flash, and left out: the inherited `<accessor name="prototype" access="readonly" type="*" declaredBy="Class"/>` that Flash lists for every class, instance accessors (inside `factory`), and the order of the entries.
- Translation: an E4X attribute read through an index (`list[i].@name`) and stored into a String slot is stored as its text, like `c.@name` (real-games Task 63; `GameSettingsValues` then calls `indexOf` on it).
- Translation: an E4X child read from a local declared XML or XMLList (`_loc2_ = _loc9_.MAP`) and stored into a String slot is stored as its text, like an attribute (real-games Task 62; mario_crossover_3 `LevelData.getCurrentLevel` then calls `split` on it). A store into an untyped or Object slot keeps the XMLList.
- Translation: an XML or XMLList passed to a parameter declared `String` is its text inside the method (AVM2 converts arguments to the parameter types on the call; mario_crossover_3 `LevelID.getWorldNumber(_loc2_.@ID)`, real-games Task 74). The method converts it on entry; other values are not converted.
- Translation: a getter and a setter are separate methods in AS3, so a class that overrides only `get x` keeps the inherited `set x` (and the other way round). A JavaScript accessor with one half hides the parent's other half; the translator writes the missing half to delegate to `super` (real-games Task 73, mario_crossover_3 `CustomMovieClip.width`).
- Translation: `§§goto(addr…)` is a jump FFDec could not decompile. Dropping it from inside a loop can turn a loop that ends into one that never does (papasfreezeria), so a loop that holds a `§§goto` is left out as a whole (real-games Task 75). Not a Flash behaviour: the jump is real in the bytecode; only its structure is lost.
- Convert: a `DefineBinaryData` character linked by the SymbolClass tag to a ByteArray subclass (Flex `mx.core.ByteArrayAsset`, from `[Embed(mimeType="application/octet-stream")]`) gives that class its bytes when it is constructed, at `position` 0. Evidence: mario_crossover_3 `LevelData` builds its levels with `XML(new LevelData_SmbXmlData())`, and tag 963 holds the text `<LEVELDATA>` (real-games Task 64). Not checked against Flash: whether two instances share one buffer (we give each its own copy).
- Convert: a SWF can place a `DefineBits*` character directly (PlaceObject3 with `placeFlagHasImage`); the child is a `flash.display.Bitmap` with its top-left corner at the placement origin. Evidence: mario_crossover_3 sprite 128 places character 127 at scale 2, and `CustomMovieClip.createMasterFromMc` reads it as `getChildAt(0) is Bitmap` and clones its `bitmapData` (real-games Task 65). Not checked against Flash: whether two placements share one BitmapData, and the smoothing of a placed bitmap.
- A `ByteArray` subclass linked to `DefineBinaryData` (a Flex `ByteArrayAsset`) holds the tag's bytes when it is constructed, with `position` 0, and each instance has its own copy (design D40 of real-games; not read in Ruffle, not measured; `template/shim/ByteArray.ts`, `template/runtime/embeddedBinaries.ts`).
- A bitmap character placed directly on a timeline is a `Bitmap` child (`getChildAt(i) is Bitmap`) with a BitmapData of the image's size. Here each placement has its own BitmapData and `smoothing` false; whether Flash shares one BitmapData between placements and what smoothing it uses were not read in Ruffle and not measured (real-games design D41; `template/runtime/player.ts` `createPlacedBitmap`).
- `getBounds` returns edges on whole twips (1/20 px): each edge is rounded to the nearest twip and the size is the difference of the rounded edges. Flash keeps bounds in twips; that it rounds to nearest here, and where in the parent chain it rounds, was not read in Ruffle and not measured. Seen in a converted game only as the failure without it: a 1 by 1 clip gave height 0.99988 and `new BitmapData` threw #2015 (real-games Task 68; `template/shim/bounds.ts` `twipRectangle`).
- `Array.sort(options)` and `Array.sort(compareFunction, options)`: the options are those of `sortOn` (1, 2, 4, 8, 16). With options alone the elements are compared as strings unless `NUMERIC`; with a function it compares and `DESCENDING` turns the order round; `UNIQUESORT` gives 0 and `RETURNINDEXEDARRAY` gives the indices, both leaving the array as it was. From the AS3 documentation, not read in Ruffle and not measured. Ours: equal elements keep their order (real-games Task 72; `template/shim/arrayExt.ts`).
- `flash.geom.Rectangle`: `contains(x, y)` takes the left and top edges and leaves out the right and bottom ones; a rectangle is empty when its width or height is 0 or less; `union` with an empty rectangle gives a copy of the other; `containsRect` allows the inner right and bottom edges on the outer ones; `topLeft`, `bottomRight` and `size` are new Points on each read, and setting `topLeft` keeps the bottom-right corner; `toString` is "(x=1, y=2, w=3, h=4)". From the AS3 documentation, not read in Ruffle and not measured (real-games Task 78; `template/shim/Rectangle.ts`).
- `describeType(value)` lists each public variable as `<variable name="..." type="..."/>`: for a class its static variables, for an instance its own and its inherited ones. Flash also writes `declaredBy` on inherited members and metadata children; neither is written here. The order of the children in Flash was not read in Ruffle and not measured; here it is the declaration order, the class before its bases (real-games D39; `src/emit/planEmit.ts`).
- `describeType(instance)` lists each public accessor of the class and of its bases as `<accessor name access type declaredBy/>`, a name once. When the getter and the setter of one name are declared in different classes of the chain, the entry here says `readwrite` and `declaredBy` names the most derived of the two; what Flash writes for such a pair was not read in Ruffle and not measured. Flash also lists the accessors of its own base classes (`x`, `alpha` of a Sprite and the like); they are not written here (real-games D39, owner decision 17; `src/emit/planEmit.ts`).
- `getDefinitionByName("Array")` gives the Array class, and the same for the other top-level classes (Object, String, Number, Boolean, Date, RegExp, Error, Function, Math): from the AS3 documentation, not read in Ruffle and not measured. Here a registered class of the same name is found first (`template/shim/utils.ts`).
- Translation: the right operand of `is` and `instanceof` can be any expression that gives a class, such as the cast `Class(c)`; `x is Class(c)` tests x against the class held in c (mario_crossover_3 `CustomMovieClip.removeObjsFromFrames`, real-games Task 87). The AVM2 `istypelate` instruction takes the class as a value from the stack, from the AVM2 overview as remembered; not read in Ruffle.
- The field initialisers of a class run before the statements of its constructor, so a statement before `super()` reads the initialised value (`var m:Machine = new Machine()` then `this.m.go(); super();`). The initialisers of a base class run when its constructor runs, so an inherited field with a computed initialiser still holds its type default there, while one with a constant initialiser already holds the constant. From how AVM2 compiles initialisers (into the constructor, constants into the slot); not read in Ruffle and not measured (real-games Requirement 18.6, owner decision 19; `src/translate/emitTs.ts` `preSuperStart`).
- Translation: AVM2 coerces an argument to the declared type of its parameter on the call, so `undefined` passed to a parameter declared `Object`, `String`, `Array`, a class or an interface is `null` inside the method (mario_crossover_3 `CustomMovieClip.convFrameToInt(param1:Object)` reads `labObj[null]`, the key "null"; real-games Requirement 14.6, Task 89). Each such parameter without a default starts with `if (p === undefined) p = null`. Not done: a parameter with a default given `undefined` explicitly takes its default, as JavaScript does, where AVM2 gives `null`; `Number` (NaN) and `Boolean` (false) parameters are not converted. Evidence: the AVM2 overview of coercion as remembered, and the game, which relies on it; not read in Ruffle.
- The cut GameMusicEmu (owner decisions 9 and 21) records silence: `recordTrack(buf, ms)` adds msToBytes(ms) zero bytes (44100 stereo float samples a second, 8 bytes each) or one sample for 0 ms, and rewinds the buffer. The real class would record the music, trim trailing silence and throw "recorded sound is silent" on an all-zero track; a cut class has none of that. mario_crossover_3 throws when the recording is empty (real-games Task 90).
- mario_crossover_3 is a named limit for networking (owner decision 10, "keep the network out of the scope"): `ScreenManager.showOpeningLogos` opens `NotConnectedMessageBox` ("Could not download required data...") unless `OnlineData` has loaded `http://data.explodingrabbit.com/super-mario-bros-crossover/data.txt.gz`, which the Shim refuses (Named_Limit `url-refused`). The game stops there, after the character graphics are built (real-games Tasks 89 and 90).
