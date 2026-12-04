# Requirements Document

## Introduction

This spec was written on 2026-12-03, after the work, from the commit history of `main` since 2026-11-30 and from the test-round log `../swf-test-games/PROGRESS.md`. No spec existed while the work was done. Each requirement below states what the code on `main` (commit `752792e`) does today, and each criterion can be traced to a commit named in `tasks.md`. Nothing here is a plan for new work, except the open items of Requirement 25, which are marked as not done.

Until 2026-11-30 the samples were test files and two small games. The product claim is "give it a Flash `.swf`, get a project that runs". To test that claim on files the authors of this repository did not choose, real Flash web games from the Internet Archive (archive.org) were converted in rounds of batches of 10. Each round measured how many games come alive in a browser. Each failure that was found was fixed by a general rule in Facts, Unpack, Convert, Translate, the Shim or the Runtime, never by a rule keyed on one game. The rounds and the fixes are this spec:

- **Block A, wrappers and packed files:** a SWF that only carries the real movie (a loader, a MochiCrypt preloader, apparat's Matryoshka loader, an LZMA file) is converted as the movie inside.
- **Block B, side files and loading:** a game that loads data files, images or its own loader info can do so.
- **Block C, Shim breadth:** Flash classes and members that real games stop on.
- **Block D, Translate fixes:** ActionScript 3 forms that real games use and that the Translator dropped or mistranslated.
- **Block E, drawing and input:** shapes, text fields, blend modes, masks, hit testing and typing.
- **Block F, web and hosting:** the web app, the fetched example games and running on macOS, Linux and the small host.
- **Block G, the test rounds:** the method and the measured results. The harness lives in `../swf-test-games`, outside this repository, and is not committed here.
- **Block H, open items.**

ActionScript 1/2 (the AVM1 path: every `AVM1:` commit and the commits of the ActionScript 1/2 path) is written up in `.kiro/specs/avm1/`. This spec refers to it and does not repeat it.

### Owner decisions recorded in this period

These are decisions of the project owner (the user). They are recorded, not open:

1. `x as T` gives `null` when `x` is not a `T`, as in AS3 (decision of 2026-12-02; `.kiro/specs/breadth/design.md` D33 and breadth Requirement 27.3; commits `b8eedbc`, `f6625c3`, `d090236`).
2. `flash.utils.Proxy` is supported in full (decision of 2026-12-03; `.kiro/specs/as3-coverage/design.md` D21; commits `65ec648`, `b93895a`, `5dce959`).
3. `ByteArray` and `BitmapData` / `Bitmap` move from gap to real classes (commit bodies of `44b2b48`: "The project owner decided to build it", and `b12a9b8`: "The user moved them to real").
4. `Microphone` is a muted stub, kept as such (user decision of 2026-12-03; commit `2dff278`).
5. E4X moves from unsupported to supported, in a first-version scope (user decision of 2026-12-03). The work is on the local E4X branch and is not on `main`. It is an open item (Requirement 25).
6. A game with a sitelock stays a named limit. The converter does not pretend to be the game's home site (`PROGRESS.md`, round r7: "Left as sitelock limit").
7. `Video` stays a gap (`.kiro/specs/robustness/design.md` gap row; `src/translate/flashApiTable.ts`).
8. Two adult games were removed from the Game_Test_Set on 2026-12-03 at the user's request (`PROGRESS.md`, resume notes). Batch 6 has 8 games since, and the set has 98.
9. GameMusicEmu is cut (user decision of 2026-12-03, owner's words: "yeah cut the gamemusicemu please"). The class `com.gme.GameMusicEmu` plays music through libgme, C code compiled with Alchemy. A game that has it runs without that music, and the run names the cut (Requirement 24.4). The decision names the class, not one game: it applies to mario_crossover_3 and super-mario-crossover, the two games of the Game_Test_Set that have the class.
10. Networking stays out of scope (user decision of 2026-12-03, owner's words: "keep the network out of the scope"). `flash.net.Socket` stays a gap with no stub (Requirement 24.5).
11. `describeType` moves from gap to partial (user decision of 2026-12-03). Asked "Build describeType constant names for Mario Crossover 3's enums?", the owner said: "Yes, build it". The `constant` entries are built; the other parts stay a named gap (Requirement 18.8).
12. `describeType` of a class also lists its public static accessors (user decision of 2026-12-03). Asked "Add public static accessor names to describeType for Mario Crossover 3?", the owner said: "Yes, add them". mario_crossover_3 reads `describeType(GameSettingsValues)..accessor` and `describeType(Cheats)..accessor` and uses each `@name`. Instance accessors and the inherited `prototype` accessor stay a named gap (Requirement 18.8).
13. Embedded binary data and directly placed bitmaps are built (user decision of 2026-12-03). Asked "Build embedded binary data and directly placed bitmaps?", the owner said: "Yes, build both". mario_crossover_3 reads its levels from three `ByteArrayAsset` classes and draws its font from a sprite that places a bitmap character directly (Requirements 9.6 and 9.7).
14. Collection fields are created on first use, before `super()` (user decision of 2026-12-04). Asked "Approve D42 change: collection fields created on first use?", the owner said: "Yes, approve it". mario_crossover_3 `LevObj` declares `private var statusEffectsDct:Dictionary = new Dictionary();`, and the `CustomMovieClip` constructor reaches `LevObj.getStatusEffect` through `gotoAndStop` while the field is still undefined. Breadth design D42 is amended.
15. A field written before `super()` is seen by the base constructors during `super()` (user decision of 2026-12-04). Asked "Approve the 18.6 change: parent constructors see fields written before super()?", the owner said: "Yes, approve it". mario_crossover_3 `Bass` writes `inheritedForceShortClassName = "MegaMan"` before `super()`, and the `CustomMovieClip` constructor reads it to pick its graphics; with the write held until after the call, `new Bass` threw. Requirement 18.6 is amended; design D42 of this spec holds the form.
16. `describeType` also lists public variables (user decision of 2026-12-04). Asked "Build describeType instance variables so a second Fable agent can fix Bloons TD5?", the owner said: "Yes, build it". bloons-tower-defense-5 `ObjectHelper.clone` copies an object by walking the `variable` children of `describeType(obj)`. Methods, instance accessors, the inherited `prototype` accessor, metadata and `factory` stay a named gap (Requirement 18.8).
17. `describeType` of an instance also lists its public accessors (user decision of 2026-12-04). Asked "Approve describeType listing instance accessors (getters/setters) too?", the owner said: "Yes, approve it". The classes of bloons-tower-defense-5 that `ObjectHelper.clone` copies hold their values in private fields behind public `get`/`set` pairs, and `clone` copies those through the `accessor` children of `describeType(obj)`; with variables alone the copy was empty. This amends decision 16 in that one point: instance accessors are no longer part of the named gap. Methods, the accessors of a Shim base class, the inherited `prototype` accessor, metadata and `factory` stay in it (Requirement 18.8).
18. Statements before `super()` that need no `this` still run first when a later one needs it (user decision of 2026-12-04). Asked "Approve: statements before super() that need no `this` still run first when a later one needs it?", the owner said: "Yes, approve it". mario_crossover_3 `SubMc` runs `this.parChar = param1; this.charNum = param1.charNum; param1.addSubMc(this); super();`; the third statement passes `this`, so all three ran after the call and the `CustomMovieClip` constructor, through the `gotoAndStop` override, read `parChar` while it was unset. Requirement 18.6 is amended again. Numbered 18 when merged: decisions 16 and 17 (describeType) were already taken.
19. A field read before `super()` first gets its initialiser's value (user decision of 2026-12-04). Asked "Approve: a field read before super() first gets its initialiser's value, as in Flash?", the owner said: "Yes, approve it". bloons-tower-defense-5 `gui.ingame.NeutralState` declares `public var childState:Machine = new Machine();` and its constructor runs `this.childState.changeState(...)` before `super(...)`. The statement needs no `this` once the field is read through a local, so it ran before the call, and the local had no value ("Cannot read properties of undefined (reading 'changeState')"). Requirement 18.6 is amended again, and breadth design D42 gets an exception.
20. An `undefined` argument is `null` in a parameter declared `Object`, `String`, `Array`, a class or an interface (user decision of 2026-12-04). Asked "Approve 14.6: an undefined argument becomes null in an Object- or class-typed parameter?", the owner said: "Yes, approve it". mario_crossover_3 `Link.SHIELD_REMOVE_ARR` holds an `undefined`, and `CustomMovieClip.convFrameToInt(param1:Object)` reads `labObj[param1]`. AVM2 coerces the argument to `null`, so Flash reads the key `"null"`, set for the unlabelled frames; with `undefined` kept, the lookup gave 0 and `new Link` threw "frame is outside of range". Requirement 14.6 is added.
21. The cut GameMusicEmu writes silence when asked to record (user decision of 2026-12-04). Asked "Approve: the cut GameMusicEmu writes silence, so Mario's sound checks pass with no sound?", the owner said: "Yes, approve it". mario_crossover_3 `SoundManager.playEmulatedSfx` records each sound effect through `GameMusicEmu.recordTrack` and throws "what the hell" when the buffer stays empty. The throw ended `Level.gameLoop` on every tick with a queued sound, before level changes and `GAME_LOOP_END`, and stopped `recordNextSnd` at start, before `openingLogosEnd`. Decision 9's cut is amended; Requirement 24.4 says how.
22. The page of a converted game shows that it is loading (user request of 2026-12-04). The owner said: "when i open the converted game in a new tab, there is no loading and stuff, so we dont know whats going on, until suddenly the game shows up, so what can we do something for this please?". Requirement 26 is new. It is in this spec because the page that opens in the new tab comes from the web result page of Requirement 22, and because real games are the ones whose scene, shapes and images take long enough to notice. Numbered 22 when merged: decisions 20 and 21 were already taken.
23. The game page loads its files several at a time (user decision of 2026-12-04). The pacman test file, opened from the live site, showed "Loading shapes" for about 16 seconds: the page asked for its 54 shape files one after another, each waiting a round trip of about 0.2 seconds. Asked "Approve loading the files in parallel (up to 8 at a time, same errors and order)?", the owner answered "Yes, approve it". Requirement 26.8 is new.

## Glossary

- **SWF_Resurrect**: The tool of this repository.
- **Pipeline**: The command (`npm run pipeline`, `src/pipeline/cli.ts`) that runs Facts, Unpack, Convert, Translate, Emit, the type-check gate and, with `--verify`, Verify.
- **Facts_Reader**: The pure reader of a SWF's header and tags (`src/facts/readFacts.ts`) that decides refusals before FFDec runs.
- **Translator**: The deterministic AS3-to-TypeScript stage (`src/translate/`).
- **Shim**: The Flash API layer in `template/shim/`, copied into every Emitted_Project.
- **Runtime**: The timeline player and the PixiJS backend in `template/runtime/`.
- **Player**: The Runtime object that owns the clock, the display tree and input (`template/runtime/player.ts`).
- **Emitted_Project**: The Vite + TypeScript + PixiJS project that the Pipeline writes.
- **Scene_JSON**: The scene description written by Convert and read by the Runtime.
- **Flash_API_Table**: The table of Flash classes with the policy `real`, `stub` or `gap` (robustness spec).
- **Named_Limit**: A named entry in the reports for a feature that is not drawn, not translated or only approximated.
- **Outcome_File**: `outcome.json`, the one result of a run (`docs/outcome.md`).
- **Wrapper**: A SWF whose own content is only a loader for another SWF that it carries in a `DefineBinaryData` tag, plain, MochiCrypt-encoded or LZMA-alone.
- **Inner_SWF**: The SWF inside a Wrapper.
- **Unwrap_Rule**: The rule in `src/facts/unwrap.ts` that decides when the Inner_SWF is converted instead of the Wrapper (`docs/outcome.md`, "Wrapper files").
- **Side_Files**: Files that a game loads at run time by a relative URL (data, images, child SWFs), given with `--side-files <dir>` or as the other entries of a zip upload.
- **Child_SWF**: A Side_File that is itself a SWF. It is not converted.
- **Game_Test_Set**: The archive.org Flash games in `../swf-test-games/`, listed in `../swf-test-games/harness/batches.json` (10 batches; 98 games since 2026-12-03).
- **Batch**: One list of `batches.json`, 10 games (batch 6: 8 games since 2026-12-03).
- **Round**: One run of the current `main` over one or more Batches, named `r0` to `r9`, with rows in `harness/results/<round>.tsv`.
- **Play_Check**: The headless Chromium script that loads a built Emitted_Project, waits, pokes it and measures the change of the picture (`harness/playcheck.mjs` v1, `playcheck2.mjs` v2, `playcheck3.mjs` v3, `playcheck4.mjs` v4).
- **Verdict**: The result of one game in one Round: `ALIVE`, `STUCK`, `BLANK`, `BROKEN` or `NO-PROJECT`, as defined in Requirement 23.
- **Baseline**: Round `r0`, run on commit `2eb1b3b`, before any fix of this spec.
- **Debug_Session**: A parallel agent session that fixed failures of one kind on its own branch (`debug-as2`, `debug-as3`), merged into `main` by a merge commit.
- **Sitelock**: Code in a game that stops it unless it runs on a named host.
- **Fetched_Game**: A third-party game that the image build downloads from the Internet Archive by SHA-256 and never commits (`npm run fetch:games`).

## Requirements

### Requirement 1: The SWF inside a wrapper is converted

**User Story:** As a user who uploads a game, I want the movie inside a loader to be converted, so that I do not get a project that only shows a preloader.

#### Acceptance Criteria

1. WHEN a SWF holds exactly one embedded SWF at the top level, that SWF is at least half of the Wrapper's uncompressed length, and its bytes pass the Facts_Reader with the upload limits, THE Pipeline SHALL convert the Inner_SWF instead of the Wrapper.
2. THE Unwrap_Rule SHALL be applied again to the Inner_SWF, at most 3 levels in all. The half and the 3 are chosen, not measured.
3. WHEN the Unwrap_Rule does not apply, THE Pipeline SHALL convert the Wrapper as before and SHALL keep the embedded-swf gap.
4. THE Pipeline SHALL write the Inner_SWF to the work directory and SHALL NOT change the input file.
5. WHEN the Inner_SWF was converted, THE Outcome_File SHALL carry the field `unwrapped` (Wrapper header and levels opened), and the reason SHALL start with the sentence that names the Inner_SWF's id and size.
6. THE web result page SHALL say which SWF inside the Wrapper was converted and that the Wrapper's own timeline and code are left out.
7. WHEN the Inner_SWF is an ActionScript 1/2 file, THE Unwrap_Rule SHALL take it as an upload would be taken (converted on the AVM1 path, `.kiro/specs/avm1/`).

### Requirement 2: MochiCrypt payloads

**User Story:** As a user, I want a game packed by MochiCrypt to be converted as the game, so that the project is not a black stage at 100 % match.

#### Acceptance Criteria

1. WHEN a file has no plain embedded SWF and holds a `DefineBinaryData` of at least half of the file that decodes as MochiCrypt does at run time (the last 32 bytes are an RC4 key, the first 131072 bytes before them are XORed with its key stream, the whole is then a zlib stream) to a SWF that passes the Facts_Reader, THE Unwrap_Rule SHALL convert that SWF.
2. THE decoder SHALL check the zlib header before inflating and the SWF signature and version after.
3. Data that is not such a payload SHALL leave the file as it was converted before.

### Requirement 3: LZMA files and LZMA-alone loaders

**User Story:** As a user, I want an LZMA-compressed SWF to be read whole, so that its facts and its inner movie are known.

#### Acceptance Criteria

1. THE repository SHALL hold its own LZMA decoder (`src/facts/lzma.ts`), written from the LZMA specification, with no new dependency.
2. WHEN a file is `ZWS`, THE Facts_Reader SHALL decode the stream and SHALL read the file through the same steps as `FWS` and `CWS`. A stream that does not decode to the declared length SHALL be `damaged`.
3. WHEN a file has no plain embedded SWF and holds a `DefineBinaryData` of at least half of the file in the LZMA-alone format whose first 8 decoded bytes start like a SWF and that decodes whole, THE Unwrap_Rule SHALL convert the decoded SWF (apparat's Matryoshka loader).

### Requirement 4: Size limit of a SWF taken out of a wrapper

**User Story:** As a user, I want a small loader that holds a large movie to be converted, so that the upload limit does not stop at the loader.

#### Acceptance Criteria

1. THE upload size limit SHALL apply to the uploaded file only.
2. Each SWF that the Unwrap_Rule takes out SHALL have its own limit of 64 MiB (`MAX_DECODED_BYTES`: file length, or declared length for `CWS` and `ZWS`), which SHALL also bound the MochiCrypt and LZMA decoders.
3. IF the Inner_SWF is above 64 MiB, THEN THE Facts stage SHALL refuse the run `too-large` with the sentence that names the id, the size and the limit, and SHALL NOT fall back to converting the loader.
4. An LZMA-alone payload SHALL be judged from its header and its first 8 decoded bytes, without a full decode.

### Requirement 5: Obfuscated ActionScript 3 and FFDec runs

**User Story:** As a user with an obfuscated game, I want FFDec to deobfuscate before it decompiles, so that the Translator gets code it can follow.

#### Acceptance Criteria

1. FOR an ActionScript 3 file, THE Unpack stage SHALL run FFDec's export with `autoDeobfuscate` on.
2. FOR an ActionScript 1/2 file, THE Unpack stage SHALL NOT pass that option. The AVM1 handling of obfuscated scripts is in `.kiro/specs/avm1/`.
3. EVERY FFDec run SHALL start Java with a 64 MiB thread stack (`-Xss64m`).
4. WHEN `SWF_RESURRECT_FFDEC_HEAP` holds a valid size, THE Unpack stage SHALL pass it as `-Xmx`. The image build SHALL set it for its prewarm only.

### Requirement 6: Side files given with the file

**User Story:** As a user whose game loads its own files, I want to give those files with the SWF, so that the converted project can load them.

#### Acceptance Criteria

1. THE CLI SHALL take `--side-files <dir>` and SHALL check the folder before any stage runs. A broken rule (links, junctions, special files, bad paths, case-only duplicates, file and folder clashes, more than 1000 files, a file over 20 MiB, over 100 MiB in all) SHALL be a usage error with exit code 2 that names the file. The limits are chosen, not measured.
2. AFTER Emit, THE Pipeline SHALL copy the files, paths kept, to `public/files/` of the Emitted_Project, and the copies SHALL be journalled so that a refused or failed run removes them.
3. A Side_File that starts like a SWF SHALL be a Child_SWF: not converted, not copied, and reported as a `child-swf` gap that names its path.
4. THE web app SHALL take a zip of the main SWF and its files. The zip reader SHALL refuse encryption, Zip64, multi-disk, names that break the side-file rules, overlapping entries and entries whose size or CRC-32 differs, and SHALL apply the same caps.
5. THE result page SHALL say what a zip brought along: the main SWF, the copied files and the Child_SWFs.

### Requirement 7: Loading classes read the project's own files

**User Story:** As a developer of a converted project, I want `URLLoader` and `Loader` to load the project's side files, so that a game that loads its data runs.

#### Acceptance Criteria

1. `URLLoader`, `URLRequest`, `URLVariables` and `Loader` SHALL be `real` in the Flash_API_Table and SHALL read only files under `files/` of the project.
2. A URL with a scheme or host, an absolute path, a backslash, an encoded slash or control character, bad percent-encoding, or `..` above `files/` SHALL be refused and SHALL NOT be fetched. The fetch SHALL send no credentials and SHALL treat a redirect as an error.
3. IF a URL is refused and the loader has a `securityError` listener, THEN THE Shim SHALL dispatch `securityError` (#2048). IF it has none, THEN THE Shim SHALL dispatch `ioError` (#2032 for `URLLoader`, #2035 for `Loader`).
4. `Loader.loadBytes` SHALL decode PNG, JPEG and GIF bytes into the Loader's content with `open`, `progress`, `init` and `complete`. SWF bytes SHALL give `ioError` (#2124) and the Named_Limit `child-swf-bytes`.
5. `LoaderContext` and `SecurityDomain` SHALL exist as stubs that keep their values.

### Requirement 8: Preloaders see a loaded movie

**User Story:** As a player, I want a game's preloader to see that the movie is loaded, so that it goes on to the title screen.

#### Acceptance Criteria

1. `DisplayObject.root` SHALL be the movie's root clip for the root and every object on its display list, and `null` for a detached object.
2. A timeline child SHALL see `root` and `stage` already in its constructor, as in Flash.
3. The movie's `loaderInfo` SHALL send one `progress` with all bytes loaded, then `init` and `complete`, after the first frame step.
4. The movie's `loaderInfo.url` SHALL be `file:///movie.swf`, the form Flash gives a movie opened from disk. `stage.loaderInfo` SHALL be the movie's `loaderInfo`.
5. `loaderInfo.uncaughtErrorEvents` SHALL exist. No `uncaughtError` event SHALL be dispatched.

### Requirement 9: Value classes are real

**User Story:** As a developer, I want the Flash value classes that real games compute with to give real results, so that no stub returns a silently wrong value.

#### Acceptance Criteria

1. `flash.geom.Matrix`, `ColorTransform`, `Matrix3D` and `Vector3D` SHALL be real value classes, and `transform` SHALL have its 3D part.
2. `ByteArray`, `Endian` and `EOFError` SHALL be real (owner decision 3). `ByteArray.uncompress` and `inflate` SHALL read zlib and raw DEFLATE synchronously with the Shim's own reader (`template/shim/zlib.ts`). Data that is not a stream SHALL throw `IOError` #2058 and leave the array as it was.
3. `BitmapData` and `Bitmap` SHALL be real (owner decision 3). `BitmapData.draw` of a display object SHALL render it through the backend. A Bitmap or BitmapData subclass linked to a bitmap character SHALL take its image.
4. `Graphics.beginBitmapFill` SHALL fill with the average colour of the bitmap (Named_Limit `bitmap-fill-solid`).
5. `ApplicationDomain` SHALL read the class registry. `Capabilities` SHALL answer with player values chosen by us and named as chosen.
6. A ByteArray subclass (such as `mx.core.ByteArrayAsset`) linked by the SymbolClass tag to a `DefineBinaryData` character SHALL hold that character's bytes when it is constructed, with `position` 0 (owner decision 13). Only a `DefineBinaryData` character that a class is linked to SHALL be carried, and only for a class that is emitted. The bytes SHALL NOT be carried for data of a class the owner cut (a data package of its row in the cut table, Requirement 24.4: the music of GameMusicEmu). For a wrapper SWF, the converted SWF is the one the unwrap rule picks (Block A), and only its tags count. A file that cannot be loaded SHALL record the Named_Limit `embedded-binary-not-loaded:<path>` and leave the ByteArray empty.
7. A `DefineBits*` character that a placement refers to SHALL be kept as a bitmap symbol of Scene_JSON, not dropped (owner decision 13). The placement keeps its depth, matrix, colour transform, name and the other placement fields. The Player SHALL build a `flash.display.Bitmap` for it whose `bitmapData` holds the image, with its top-left corner at the placement's origin. A placed character with no exported image SHALL be dropped as before and SHALL record a Named_Limit (breadth Requirement 9.6). This rule replaces breadth Requirement 9.6 for placed characters; the real-games spec owns it.
8. `flash.geom.Rectangle` SHALL have the members of the AS3 class: the corners and `size` as Points with setters, `contains`, `containsPoint`, `containsRect`, `union`, `clone`, `equals`, `isEmpty`, `setEmpty`, `setTo`, `copyFrom`, `inflate`, `inflatePoint`, `offsetPoint` and `toString`. `contains` SHALL leave out the right and bottom edges, and `union` with an empty rectangle SHALL give a copy of the other.

### Requirement 10: flash.utils.Proxy

**User Story:** As a developer, I want a class that extends `flash.utils.Proxy` to work, so that a game that uses one keeps its document class.

#### Acceptance Criteria

1. THE Shim SHALL export the class as `flash_utils_Proxy`, never `Proxy`, so that the JavaScript global is not shadowed.
2. Property reads, writes, calls, `delete`, `in` and enumeration of a name that is not a fixed member SHALL go to the `flash_proxy` methods.
3. THE Translator SHALL bind `extends Proxy` and `extends flash.utils.Proxy` to `flash_utils_Proxy`, and a direct subclass SHALL list its instance fields in `_proxyFixedNames`.
4. This SHALL follow `.kiro/specs/as3-coverage/design.md` D21 (owner decision 2).

### Requirement 11: Stubs and names that real games stop on

**User Story:** As a player, I want a game that names a Flash class we do not implement to go on running, so that one missing name does not stop the whole game.

#### Acceptance Criteria

1. `Microphone` SHALL be a muted stub: `getMicrophone()` gives one muted microphone, settings are stored and read back, and no activity, status or sample data event is dispatched (owner decision 4).
2. `System`, `LoaderContext`, `SecurityDomain`, `SoundLoaderContext`, `ContextMenu`, `ContextMenuItem`, `ContextMenuBuiltInItems` and `LocalConnection.allowInsecureDomain` SHALL be stubs that record their use.
3. `DropShadowFilter`, `BlurFilter`, `BevelFilter`, `ColorMatrixFilter` and `GlowFilter` SHALL keep their parameters and SHALL NOT be drawn (Named_Limit `filter-not-drawn:<Class>`).
4. `Font`, `StyleSheet`, `TextFormat`, `FrameLabel`, `Scene`, `ContextMenuEvent`, `IEventDispatcher`, `Namespace`, the AS3 constant classes and the four top-level error classes JavaScript lacks SHALL exist. A feature that is stored and not drawn SHALL record its Named_Limit.
5. A stub's default values SHALL come from the AS3 documentation and SHALL be named as not measured in the commit.

### Requirement 12: Display object and Stage members

**User Story:** As a developer, I want the display members that real games use, so that a game does not stop on "is not a function".

#### Acceptance Criteria

1. `DisplayObjectContainer` SHALL have `addChildAt`, `removeChildAt`, `removeChildren`, `getChildIndex`, `setChildIndex`, `swapChildren`, `swapChildrenAt` and `contains`.
2. `MovieClip` SHALL have `scenes`, `currentScene` and `currentFrameLabel`, and `gotoAndStop` and `gotoAndPlay` SHALL take `null` for no scene.
3. `DisplayObject` and the Stage SHALL have `localToGlobal` and `globalToLocal`. `Stage.stage` SHALL be the Stage.
4. `Stage.invalidate` SHALL send one `render` pass before the next draw.
5. `Event.preventDefault` and `isDefaultPrevented` SHALL work for a cancelable event.
6. `for (k in displayObject)` SHALL list only dynamic properties.
7. `Graphics` SHALL have `drawRect`, `drawRoundRect`, `drawEllipse`, `curveTo` and `cubicCurveTo`. `drawRoundRect` has square corners (Named_Limit `drawRoundRect-corners`).
8. `EventDispatcher` SHALL have `willTrigger(type)`: true when the object or one of its ancestors on the display list has a listener for the type.
9. `DisplayObject` SHALL have `hitTestObject(obj)`: true when the bounding boxes of the two objects overlap in stage coordinates. An object without content hits nothing. `DisplayObject.cacheAsBitmap` SHALL be stored and read back and SHALL NOT change drawing.
10. `DisplayObject` SHALL have `hitTestPoint(x, y, shapeFlag)`: true when the stage point is inside the object's bounding box. With `shapeFlag` true the box SHALL still be tested and the Named_Limit `hitTestPoint-shapeFlag-box` SHALL be recorded.
11. `DisplayObject.getBounds` SHALL return a rectangle whose four edges are whole twips (1/20 of a pixel), with the size taken from the rounded edges, so that a content edge of one pixel is exactly 1.

### Requirement 13: Class names for reflection

**User Story:** As a developer, I want `getDefinitionByName` and `getQualifiedClassName` to agree for Shim and game classes, so that component code finds its own classes.

#### Acceptance Criteria

1. WHEN code calls `getDefinitionByName`, THE registry SHALL also hold each Shim class under its Flash name.
2. `getQualifiedClassName` of a game class SHALL give `pkg::Name`, and the qualified name SHALL win over the Player's short registration.

### Requirement 14: Casts and type tests

**User Story:** As a developer, I want AS3 casts and type tests translated with their AS3 meaning, so that code that relies on them behaves the same.

#### Acceptance Criteria

1. A call of a known class name with one argument (`MovieClip(x)`), `Class(x)` and `Function(x)` SHALL be a cast, not a call.
2. `x as C` SHALL be `null` when `x` is not a `C` (owner decision 1).
3. `x is int`, `uint`, `Number`, `String`, `Boolean` and `Object` SHALL test the value's type as AVM2 does.
4. `new Number()`, `new Boolean()`, `new String()`, `new int()` and `new uint()` SHALL give the primitive value.
5. A value stored into a slot declared `int` or `uint` SHALL be coerced.
6. A parameter declared with a type other than `*`, `int`, `uint`, `Number` and `Boolean` (that is `Object`, `String`, `Array`, a class or an interface) SHALL hold `null` when the caller passes `undefined`, as AVM2 coerces an argument to its parameter type (owner decision 20). Named limits: an optional parameter given `undefined` explicitly takes its default value, as JavaScript does (AVM2 gives `null`); `Number` and `Boolean` parameters are not converted.

### Requirement 15: Statements

**User Story:** As a developer, I want the statements of ordinary AS3 methods translated, so that whole methods are not left as comments.

#### Acceptance Criteria

1. `switch` and `try` / `catch` / `finally` SHALL be translated.
2. Function expressions SHALL be translated. In instance code they are arrow functions; a function expression that writes `this` explicitly SHALL get one loose-type Diagnostic. In static code a function expression that uses `this` SHALL keep its own `this`.
3. Local function declarations SHALL be translated and hoisted.
4. A statement that reads or writes the name of a local whose declaration was not translated SHALL be left untranslated with a message that names the local.

### Requirement 16: Load order of modules

**User Story:** As a player, I want a converted game to load, so that no module fails before the first frame.

#### Acceptance Criteria

1. THE import-cycle analysis SHALL treat a static initialiser and top-level code as load-time uses, as it does `extends`, and SHALL cut cycles back to them.
2. A static field whose initialiser is more than a literal SHALL be initialised lazily, on first use.
3. In a class that extends another, an instance field with a constant initialiser or a type default SHALL exist before the base constructor runs (`.kiro/specs/breadth/design.md` D42).
4. Package-level constants, variables and functions SHALL be translated.
5. A package function named `yield` or `await` SHALL be emitted as `name$`.
6. A file that exports no binding of its own name SHALL be left out of the class registry.

### Requirement 17: Names and imports

**User Story:** As a developer, I want each name in decompiled code bound to the right class, so that a correct file does not fail with "is not defined".

#### Acceptance Criteria

1. The imports inside the package block SHALL win over those of a helper class after it.
2. A name with no import SHALL bind to the only class of that simple name, when there is exactly one and it is no Shim name.
3. A name that matches copies of one class (same file apart from the package line) SHALL bind the first.
4. Members in user namespaces SHALL be public, and `ns::x` SHALL be `x`.
5. A method read through a local typed as its own class SHALL be bound to the object.
6. Classes with `[Embed]` metadata SHALL be kept, since names built at run time can reach them.
7. A script that FFDec wrote as `<Name>_<n>.as` because another class name differs only in case SHALL be read under the name it declares, when that name is `<Name>` in the same package.

### Requirement 18: Collections and the E4X boundary

**User Story:** As a developer, I want Vector, Dictionary and untyped loops translated, and E4X to fail per statement, so that one form does not cost a whole file.

#### Acceptance Criteria

1. A Vector literal SHALL be an array literal, and `Vector.<T>` in value position SHALL be `Array`.
2. `for` and `for each` over a Dictionary, or over a class that extends Dictionary, SHALL walk its keys and values. `++` on a Dictionary index SHALL be translated.
3. `for each` over an untyped value SHALL walk its values.
5. `for each` over a typed value that is null or undefined (an Array, a Vector, a Dictionary) SHALL walk nothing and raise no error, as `for (k in d)` over a null Dictionary SHALL.
6. Top-level constructor statements that come before `super(...)` in AS3 SHALL run before the call when, with field accesses read through locals, they need no `this`. When one needs `this` otherwise (a method call, or `this` as a value), that statement and every statement after it SHALL run after the call, in their order, and the statements before it SHALL still run before the call (owner decision 18). A field declared in the constructor's own class that one of those statements reads before any of them writes it SHALL be read with the value of its initialiser, or with its type default when it has none, as in AS3, where the field initialisers of a class run before its constructor body. The initialiser SHALL be evaluated once, before those statements, and the field SHALL then count as written by the constructor: the base constructors see that value during `super(...)` and the field holds it after the call. When the initialiser itself needs `this`, the statement that reads the field SHALL count as one that needs `this`. An inherited field read there SHALL give its constant default when it has one and otherwise its type default, because in AS3 the base class's initialisers have not run yet (owner decision 19). A field they write SHALL be read with the written value by the base constructors, and by any method those call on the instance, while `super(...)` runs (owner decision 15). After the call, a field declared in the constructor's own class SHALL hold the written value, and an inherited field SHALL hold it unless a base constructor wrote that field during the call, in which case the base constructor's value SHALL stay, as in AS3. This holds for a field whose declaring class is translated and known to the translation, and only for a field, not for an accessor; otherwise the field is assigned after the call, as before. Named limits: if `super(...)` throws, the written value stays pending for objects of that exact class while their own constructors run; a write inside a branch that did not run is still assigned after the call with the value of the unwritten local (`undefined`), as before.
4. An E4X XML literal SHALL be one token. E4X in the first-version scope SHALL be translated (owner decision 5, translate D11). Each named gap SHALL raise the per-statement error, so the statement is left as a comment and the class is kept: user namespaces on XML and `ns::name` other than `public`, `internal`, `protected` and `private`; `describeType` beyond its `constant` entries (Requirement 18.8); `xml += <b/>`; compound assignment or `++` on an attribute; and a store into a `..`, `.*` or filter result.
7. A statement in a class body, outside any method, SHALL run with the static initialisers in source order, when the class is first used. In a class that has such statements, every static SHALL be set in that order, literal ones included. In a class with no static field, the statements SHALL run when the module is evaluated.
8. `describeType(v)` of a translated class, or of an instance of one, SHALL give an XML `<type>` whose `constant` children name the constants that Flash lists: the static constants for a class, the instance constants for an instance, each with `name` and `type` attributes (owner decision 11). `for each (c in describeType(x).constant)` and `c.@name` SHALL work on it. For a class, the `<type>` SHALL also have one `accessor` child for each public static accessor of the class, a getter and a setter of one name listed once, with `name`, `access` (`readonly`, `writeonly` or `readwrite`), `type` and `declaredBy` attributes (owner decision 12); `describeType(cls)..accessor` and `@name` SHALL work on it. The `<type>` SHALL also have one `variable` child, with `name` and `type` attributes, for each public variable that Flash lists: the static variables of the class for a class, and for an instance the instance variables of its class and of every base class (owner decision 16); `for each (v in describeType(obj).variable)` and `v.@name` SHALL work on it. Private, protected and internal variables SHALL NOT be listed. For an instance, the `<type>` SHALL also have one `accessor` child for each public instance accessor of its class and of every translated base class, with the same four attributes (owner decision 17): a name SHALL be listed once, `access` SHALL say which of get and set exist anywhere along the chain, and `declaredBy` SHALL name the most derived class that declares one of them; `for each (a in describeType(obj).accessor)` and `a.@name` SHALL work on it. Private, protected and internal accessors SHALL NOT be listed. Methods, the accessors of a Shim base class, the inherited `prototype` accessor, metadata and `factory` SHALL NOT be listed, and the first call SHALL record the Named_Limit `describeType-constants-only`, which says so. A value that is not of a translated class SHALL give a `<type>` with no `constant` child.
9. An E4X attribute `x.@a` stored with `=` into a field or local declared `String` SHALL be stored as its text, as AVM2 coerces it on the store.
10. `Array` SHALL have `sortOn(names, options)` and the constants `CASEINSENSITIVE`, `DESCENDING`, `UNIQUESORT`, `RETURNINDEXEDARRAY` and `NUMERIC`. `names` is one field name or an array of names; `options` is one value for every field or an array with one value per field. `sortOn` SHALL NOT be enumerable, so `for (k in array)` lists the indices only.
11. `Array.sort` SHALL take the AS3 forms `sort(options)` and `sort(compareFunction, options)` with the same option constants, and SHALL leave `sort()` and `sort(compareFunction)` as JavaScript has them.

### Requirement 19: Code that FFDec writes for obfuscated files

**User Story:** As a user with an obfuscated game, I want FFDec's special forms handled, so that the Translator does not drop whole classes.

#### Acceptance Criteria

1. A name that FFDec escapes between section signs SHALL become one identifier (`src/convert/ffdecNames.ts`).
2. Code that FFDec could not decompile (`§§push`, `§§pop`, `§§goto`, jump labels) SHALL be a statement gap, not a parse failure of the file.
3. A local register that is read and never written (an obfuscator guard) SHALL be declared, and a `super()` inside such a guard SHALL be moved out.
4. `_temp_1.super.x` SHALL be written as `super.x`.
5. A `break` or `continue` that names a label no statement around it carries (FFDec output for obfuscated code) SHALL be a statement gap, not a parse failure of the file.

### Requirement 20: Drawing

**User Story:** As a player, I want the converted game to look like the original, so that shapes, text, blend modes and masks are right.

#### Acceptance Criteria

1. An outline without geometry SHALL NOT blank the stage. The holes of a contour SHALL be cut from its own fill only. Curve detail SHALL follow a shape's scale on the stage. The nesting of contours SHALL follow the curves. A sub-pixel stroke of an enlarged shape SHALL keep its width. A colour offset on a removed clip SHALL do nothing.
2. A shape file that carries its linkage name (`<id>_<name>.svg`) SHALL be read.
3. Dynamic and input text fields SHALL be placed and drawn.
4. A placement's blend mode SHALL be written to Scene_JSON. `multiply`, `screen` and `add` SHALL be drawn. Every other mode SHALL be drawn as normal with the Named_Limit `blend-mode-as-normal:<mode>`.
5. `DisplayObject.mask` SHALL clip the masked object. A mask that is not on the display list SHALL NOT clip and SHALL record a Named_Limit.
6. Drawing and measuring SHALL use the stored scale, not an overridden `scaleX` getter.
7. A clip that the timeline creates later SHALL run its frame-1 script.

### Requirement 21: Input

**User Story:** As a player, I want to click, drag and type in the converted game as in the original.

#### Acceptance Criteria

1. A timeline shape SHALL be hit where it has paint, not over its whole bounding box.
2. `Sprite.hitArea` SHALL be used by hit testing.
3. `Sprite.startDrag` and `stopDrag` SHALL make the sprite follow the pointer inside its bounds.
4. A mouse press over an input text field SHALL give it the typing. `stage.focus = field` SHALL do the same. `maxChars` and `restrict` SHALL limit what is typed.

### Requirement 22: Web and hosting

**User Story:** As a visitor of the live site, I want example games and a result page that tells the truth, on the small host.

#### Acceptance Criteria

1. Five freeware web games and one MIT game SHALL be Fetched_Games: downloaded at image build, pinned by SHA-256, never committed. A failed download SHALL skip that sample only, and a fetched game that does not convert SHALL only warn.
2. A refusal that the Facts decide SHALL be settled at once, without a queue or a process.
3. The job page SHALL ask for the job directly when the event stream has said nothing for 4 seconds.
4. A result that nobody measured SHALL say "not run" and SHALL NOT say "It lives".
5. Bitmap images SHALL be requested with CORS, so that the sandboxed preview frame draws them. The Ruffle frame SHALL show the whole stage of the original.
6. A timed-out child process SHALL be killed with its descendants on POSIX, and file URL importers SHALL resolve on POSIX.
7. The list of what was left out SHALL show entries of the same kind that say the same thing as one row, with the count and every place it applies to. No entry SHALL be dropped. The tile SHALL give the count of rows and, when rows were merged, the count of entries as well.
8. The converted preview SHALL fill its pane as the original does: the whole stage, aspect kept, nothing cut, whatever the stage's own size.

### Requirement 23: Test rounds on real games

**User Story:** As the owner, I want a measured number of real games that come alive, so that the claim "get a project that runs" rests on a count.

#### Acceptance Criteria

1. THE Game_Test_Set SHALL be archive.org Flash games in Batches of 10, listed in `harness/batches.json`.
2. EACH Round SHALL convert every game with the current `main` and `--verify`, build the project, and run the Play_Check in headless Chromium.
3. THE Verdict SHALL be `ALIVE` when the picture changes by at least 1 % when idle or after input; `STUCK` when it draws and nothing changes; `BLANK` when the final frame has 4 colours or fewer; `BROKEN` when the page fails; `NO-PROJECT` when the converter refused or made no project.
4. WHEN the Play_Check changes, THE Baseline SHALL be measured again with the new Play_Check on the same built projects, so that comparisons stay like-for-like.
5. Rounds SHALL run without other heavy jobs, and totals SHALL be compared, not single games (noise of 1 or 2 games per Batch was measured in round r2).
6. THE harness and its results SHALL stay outside this repository.

### Requirement 24: Named limits stay named

**User Story:** As a user, I want the tool to say what it does not do, so that a game that does not run has a named reason.

#### Acceptance Criteria

1. THE Shim SHALL NOT pretend to be a game's home site (owner decision 6). `loaderInfo.url` SHALL give a local file URL, which is what Flash gives a movie opened from disk, and no other host. A game whose Sitelock refuses that URL stays a limit. Today that limit is recorded in the test log (`PROGRESS.md`, round r7 note), not as a Named_Limit id in code.
2. `Video` SHALL stay a gap in the Flash_API_Table (`src/translate/flashApiTable.ts`, reason "video is out of scope"; owner decision 7).
3. A Child_SWF SHALL NOT be converted, and SHALL be named as a gap.
4. WHEN a script declares `com.gme.GameMusicEmu` and imports libgme (the Alchemy part: package `sample.libgme` as Alchemy 2 builds it, or `cmodule.libgme` as Alchemy 1 builds it), THE Translator SHALL replace that class with a generated stand-in (owner decision 9). The stand-in keeps the base class and the members, returns a neutral value from each method and getter, and imports nothing from libgme, so the classes that use GameMusicEmu are no longer left out. Its constructor SHALL record the Named_Limit `class-cut:com.gme.GameMusicEmu`, which says that music does not play, and the Translation_Report SHALL list the cut class with its reason. No other class is cut by this rule. The games it applies to are mario_crossover_3 and super-mario-crossover. The stand-in's `recordTrack(buf, ms)` SHALL write silence (owner decision 21): msToBytes(ms) zero bytes after the buffer's position, at 44100 stereo float samples a second and 8 bytes a sample, rounded to a whole sample, or one zero sample for 0 ms; then it SHALL set the buffer's position to 0. Nothing plays: the game gets a silent recording where it checks that one was made.
5. `flash.net.Socket` SHALL stay a gap in the Flash_API_Table, with no stub (owner decision 10). ssf2 (`ssf2_20201202_1701`) is a named limit for networking: its `TLSSocket` extends `flash.net.Socket`, so it and the 126 classes that depend on it are left out (round 10).

### Requirement 25: Open items

**User Story:** As the owner, I want the work that is not done listed, so that it is not mistaken for done.

#### Acceptance Criteria

1. E4X, first-version scope (owner decision 5), SHALL be listed as open until it is on `main`. The local E4X branch holds it, re-checked on nine games (Task 45). It closes when that branch is picked onto `main`.
2. The re-measure of round r9 and of the Baseline with Play_Check v4 SHALL be listed as open. `results/r9-v4.tsv` holds 18 of 98 rows.
3. Round 10 with Play_Check v4, after the round-9 fixes, SHALL be listed as open.
4. The cut of GameMusicEmu (owner decision 9, Requirement 24.4) SHALL be listed as open until its Translator commit (Task 53) is on `main`.
5. Checks that the commit bodies name as not done (pixels of `BitmapData.draw` in a browser, the Pixi picture of blend modes, the full suite after several Shim commits) SHALL be listed as open.

### Requirement 26: The game page shows that it is loading

**User Story:** As someone who opens a converted game in a new tab, I want to see that it is loading and how far it is, so that I do not look at an empty page until the game appears.

#### Acceptance Criteria

1. From its first paint until the Player has drawn its first frame, the emitted page SHALL show a loading panel (owner decision 22). The panel SHALL be an HTML element of the page, outside the canvas and not part of the stage.
2. The panel SHALL show the game's name: the title given to the conversion (the `--title` option of the pipeline; the web server gives the name it shows for the upload or the sample), else the name of the SWF file without its extension. The same text SHALL be the page's `<title>`.
3. The panel SHALL say which step is under way (the game's code, the scene, the shapes, the images, the embedded data, starting) and SHALL show a bar and a count of the items loaded out of the items known. Progress SHALL come only from files that have really been loaded; no timer SHALL move it. While the code is fetched, before any module runs, the page cannot count; the panel SHALL say that the code is loading and the bar SHALL stay empty.
4. WHEN the Player has drawn its first frame, THE panel SHALL be removed from the page. With `?play=1` (Play_Tests, where the test drives the drawing) it SHALL be removed when the Player is built. With `?timelineOnly` (the Verify_Stage, which compares pixels) it SHALL not be shown.
5. IF loading fails, THEN THE panel SHALL stay and SHALL say what failed: the file, when one is known, and the error text. This covers a code file that cannot be fetched, a module that fails to evaluate (the Load_Error_Report of as3-coverage Requirement 25.7, which is still set), the scene, a shape, and an error thrown while the game starts.
6. The panel SHALL need no new dependency and no request to another host: its markup and style are in `index.html`, with the colours and fonts of the site.
7. Named limit: a game that never draws a first frame keeps the panel on the page, so a whole-page screenshot of such a game shows the panel and not an empty page. Play_Check counts colours on the whole page, so such a game can read as stuck where it read as blank.
8. The page SHALL fetch the shapes, the placed bitmaps, the embedded bitmaps and the embedded binaries with up to 8 requests open at a time, not one after another (owner decision 23). The result SHALL be the same as a load one at a time: the items are handed to the backend and recorded in their order in the scene or the list, a failure reports the first failing item in that order with the same message, and the panel counts an item only when it has been loaded.
