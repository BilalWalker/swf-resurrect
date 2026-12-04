# Implementation Plan: real-games

Written on 2026-12-03 after the work, from the commit history; each task names the commits that did it.

## Overview

Language: TypeScript (strict), as in the rest of the repository. This plan is a record, not a plan for new work. No spec existed while the work was done. The commits are on `main` up to `752792e`, from 2026-11-30 to 2026-12-03. The game test harness and its results are in `../swf-test-games/`, outside this repository; tasks of Block G name files there and have no commits here.

The work did not follow the order below. It followed the Rounds: each Round of real games showed the next failures, and each failure became a general fix. The tasks group the fixes by kind: A wrappers and packed files, B side files and loading, C Shim breadth, D Translate fixes, E Runtime and Convert drawing and input, F web and hosting, G the test rounds, H open items.

Every task marked `- [x]` names the commits that did it and the test files those commits added or changed. A task marked `- [ ]` is not done on `main`. ActionScript 1/2 work (all `AVM1:` commits and the commits of the AVM1 path) is in `.kiro/specs/avm1/tasks.md` and is not repeated here. Where a commit of this plan touches both, it is listed here and the overlap is named.

Where a commit body says what it did not verify, the task repeats it. Those items are collected in Task 48.

## Tasks

### Block A: wrappers and packed files

- [x] 1. Pipeline: convert the SWF inside a wrapper
  - The Unwrap_Rule in `src/facts/unwrap.ts`: exactly one embedded SWF at the top level, at least half of the Wrapper, passes the Facts_Reader; at most 3 levels. The Inner_SWF is written to the work directory; the input is never changed. The Outcome_File gains `unwrapped`. The web result page and the refused view say which SWF was converted. `docs/outcome.md` and the README name the rule. An ActionScript 1/2 Inner_SWF is now unwrapped too (`2f2f363`, overlap with the AVM1 spec). `ff00d5b` gathers ActionScript 1/2, wrappers and several files into one README section (overlap with the AVM1 spec).
  - Commits: `26582fa`, `4ae9758`, `4ed0df3`, `a82d364`, `2f2f363`, `ff00d5b`
  - Tests: `test/unit/unwrap.test.ts`, `test/property/unwrap.property.test.ts`, `test/unit/unwrapPipeline.test.ts`, `test/e2e/unwrap.e2e.test.ts` (a CWS wrapper around `clickgoto` built in the test, real FFDec), `test/web/unwrapText.test.ts`, `test/web/resultStates.chromium.test.ts`, `test/unit/breadthCorePurity.test.ts`
  - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7_

- [x] 2. Unpack: convert the SWF inside a MochiCrypt preloader
  - `decodeMochiCrypt` (`src/facts/mochiCrypt.ts`): RC4 key in the last 32 bytes, the first 131072 bytes XORed, then zlib. Checks the zlib header before and the SWF signature and version after. The commit body reports that over the 100 local test files the rule opened exactly two more files; neither played yet at that commit.
  - Commits: `10a6756`
  - Tests: `test/unit/mochiCrypt.test.ts`
  - _Requirements: 2.1, 2.2, 2.3_

- [x] 3. Facts: an LZMA decoder written in the repository, and ZWS files read whole
  - `src/facts/lzma.ts`: range decoder, literal, match and rep coding, end marker; `decodeLzma` and `decodeLzmaAlone`, pure. A `ZWS` file is decoded and goes through the same steps as `FWS` and `CWS`; a stream that does not decode to the declared length is `damaged`. The pipeline's two ZWS exceptions are removed.
  - Commits: `d95c090`, `10552c8`
  - Tests: `test/unit/lzma.test.ts`, `test/unit/readFacts.test.ts`, `test/unit/embeddedSwf.test.ts`, `test/unit/embeddedGap.test.ts`, `test/unit/pipelineObfuscated.test.ts`, `test/unit/unwrap.test.ts`; support `test/support/lzmaLiterals.ts`, `test/support/hostileSwf.ts`
  - _Requirements: 3.1, 3.2_

- [x] 4. Facts: unwrap apparat's Matryoshka loader
  - `lzmaAloneCandidate`, a third wrapper form: a `DefineBinaryData` of at least half of the file with an LZMA-alone header, whose first 8 decoded bytes start like a SWF, and that decodes whole.
  - Commits: `f839654`
  - Tests: `test/unit/unwrap.test.ts`
  - _Requirements: 3.3_

- [x] 5. Pipeline: a SWF taken out of a wrapper has its own 64 MiB limit
  - The upload limit applies to the uploaded file only. `MAX_DECODED_BYTES` (64 MiB) bounds each Inner_SWF and the MochiCrypt and LZMA decoders. Above it the run is refused `too-large` with its own sentence; no silent fall-back to the loader.
  - Commits: `851973f`
  - Tests: `test/unit/unwrap.test.ts`, `test/unit/unwrapPipeline.test.ts`
  - _Requirements: 4.1, 4.2, 4.3, 4.4_

- [x] 6. Unpack: export ActionScript 3 with FFDec's deobfuscation on
  - `-config autoDeobfuscate=1` for an ActionScript 3 file. The ActionScript 1/2 case passes no `deobfuscate` key; its own handling of obfuscated scripts is in the AVM1 spec (`6658390`, `752792e`).
  - Commits: `e4823cf`, `b23d4d8`
  - Tests: `test/unit/unpack.test.ts`, `test/unit/pipelineFacts.test.ts`
  - _Requirements: 5.1, 5.2_

### Block B: side files and loading

- [x] 7. Pipeline: copy side files given with `--side-files` into the project
  - Checks before any stage (usage error, exit 2, naming the file); copies after Emit to `public/files/`, journalled; a Child_SWF is a `child-swf` gap. Pure rules in `src/sidefiles/sidePaths.ts`. The e2e test notes that `clickgoto` loads no files, so the loading classes are covered by unit tests only. Not verified in the commit: a real game.
  - Commits: `727427a`, `e043ae1`
  - Tests: `test/unit/sideFiles.test.ts`, `test/property/sidePaths.property.test.ts`, `test/e2e/sideFiles.e2e.test.ts`, `test/web/sideFilesText.test.ts`, `test/unit/breadthCorePurity.test.ts`
  - _Requirements: 6.1, 6.2, 6.3, 24.3_

- [x] 8. Web: take a zip of the main SWF and the files it loads
  - `web/server/unzip.ts`, a strict reader on Node's zlib with no new dependency. The main SWF is the only top-level SWF or the one named in `X-Main-Swf`; the rest goes to the CLI as `--side-files`. The result page shows what the zip brought along. Not verified in the commit: a real browser upload of a zip.
  - Commits: `685c701`, `2eb1b3b`
  - Tests: `test/web/unzip.test.ts`, `test/web/zipUpload.test.ts`, `test/property/unzip.property.test.ts`, `test/web/jobState.test.ts`, `test/web/outcomeText.test.ts`, `test/web/stageLines.test.ts`; support `test/support/rawZip.ts`
  - _Requirements: 6.4, 6.5_

- [x] 9. Shim: real URLLoader, URLRequest, URLVariables and Loader over side files
  - `template/runtime/localUrl.ts` (pure) refuses any URL outside `files/`. `URLLoader` reads text, variables and binary; `Loader` shows PNG, JPEG and GIF; a child SWF gives `ioError` and a Named_Limit. Event order follows the AS3 documentation, not read in Ruffle, not measured. Not verified: a real game loading files in a browser.
  - Commits: `9e4c2d7`
  - Tests: `test/unit/netShim.test.ts`, `test/property/localUrl.property.test.ts`, `test/unit/apiStubs.test.ts`, `test/unit/flashApiTable.test.ts`, `test/unit/stubDependents.test.ts`, `test/unit/report.test.ts`, `test/unit/shimMembers.test.ts`, `test/unit/shimMovieClip.test.ts`
  - _Requirements: 7.1, 7.2_

- [x] 10. Shim: `Loader.loadBytes`, `ioError` for a refused URL, `LoaderContext` and `SecurityDomain`
  - `loadBytes` decodes images and refuses SWF bytes (#2124, Named_Limit `child-swf-bytes`). A refused URL gives `ioError` (#2032 or #2035) when no `securityError` listener is there. `LoaderContext` and `SecurityDomain` are stubs that keep their values.
  - Commits: `1bc7932`, `32de787`, `82c3db0`
  - Tests: `test/unit/loaderLoadBytes.test.ts`, `test/unit/netShim.test.ts`, `test/unit/loaderContextStub.test.ts`, `test/unit/flashApiTable.test.ts`, `test/unit/shimMovieClip.test.ts`
  - _Requirements: 7.3, 7.4, 7.5, 11.2_

- [x] 11. Shim and Runtime: preloaders see a loaded movie
  - `root` and `loaderInfo` of a display object; `root` and `stage` already set in a timeline child's constructor (`withFutureParent`); the movie's `loaderInfo` sends `progress`, `init` and `complete`; `loaderInfo.url` is `file:///movie.swf`; `stage.loaderInfo` is the movie's; `uncaughtErrorEvents` exists and dispatches nothing.
  - Commits: `e7732f1`, `9f3bc17`, `53df637`, `a6e585a`, `f59fa0d`, `b1e52c3`
  - Tests: `test/unit/stage.test.ts`, `test/unit/movieLoadEvents.test.ts`, `test/unit/uncaughtErrorEvents.test.ts`, `test/unit/shimMembers.test.ts`, `test/unit/shimMovieClip.test.ts`
  - _Requirements: 8.1, 8.2, 8.3, 8.4, 8.5, 24.1_

### Block C: Shim breadth

- [x] 12. Shim: real `Matrix`, `ColorTransform`, `Matrix3D`, `Vector3D` and the 3D part of `transform`
  - From `gap` to `real` in the Flash_API_Table.
  - Commits: `6163c11`, `72c352d`
  - Tests: `test/unit/matrix.test.ts`, `test/unit/colorTransform.test.ts`, `test/unit/matrix3D.test.ts`, `test/unit/transform3D.test.ts`, `test/unit/flashApiTable.test.ts`, `test/unit/shimMembers.test.ts`, `test/unit/shimMovieClip.test.ts`
  - _Requirements: 9.1_

- [x] 13. Shim: real `ByteArray`, `Endian`, `EOFError`, and `uncompress` / `inflate`
  - Owner decision 3. `template/shim/zlib.ts` reads DEFLATE in full with the zlib header and Adler-32 check, synchronously. Data that is not a stream throws `IOError` #2058. `EOFError` now extends `IOError`.
  - Commits: `44b2b48`, `fb5c9e9`
  - Tests: `test/unit/byteArray.test.ts`, `test/unit/zlib.test.ts`, `test/unit/flashApiGap.test.ts`, `test/unit/flashApiTable.test.ts`, `test/unit/shimMembers.test.ts`, `test/unit/shimMovieClip.test.ts`
  - _Requirements: 9.2_

- [x] 14. Shim, Runtime and Convert: `BitmapData`, `Bitmap`, `draw` of display objects, bitmap characters, bitmap fills
  - Owner decision 3. Pixels as RGBA bytes; `draw()` of a display object through the Player's rasterizer and the Pixi backend; a class linked to a bitmap character takes its image (Unpack exports `image` for ActionScript 3); `beginBitmapFill` fills with the average colour (Named_Limit `bitmap-fill-solid`). Not verified in `2b6ea58`: the pixels a real `draw()` gives in a browser, and the full suite; that commit adds no test file.
  - Commits: `b12a9b8`, `2b6ea58`, `8129309`, `b699230`
  - Tests: `test/unit/bitmapData.test.ts`, `test/unit/embeddedBitmapFiles.test.ts`, `test/unit/bitmapFill.test.ts`, `test/unit/pipelineFacts.test.ts`, `test/unit/flashApiGap.test.ts`, `test/unit/flashApiTable.test.ts`, `test/unit/shimMembers.test.ts`, `test/unit/shimMovieClip.test.ts`
  - _Requirements: 9.3, 9.4_

- [x] 15. Shim: `ApplicationDomain`, `Capabilities` and `System`
  - `ApplicationDomain` reads the class registry. `Capabilities` answers with player values chosen by us. `System` is a silent stub.
  - Commits: `ed08811`, `d9a7361`, `6de9b56`
  - Tests: `test/unit/applicationDomain.test.ts`, `test/unit/classNameLiterals.test.ts`, `test/unit/capabilities.test.ts`, `test/unit/systemStub.test.ts`, `test/unit/flashApiTable.test.ts`, `test/unit/shimMembers.test.ts`, `test/unit/shimMovieClip.test.ts`
  - _Requirements: 9.5, 11.2_

- [x] 16. Shim and Translate: full `flash.utils.Proxy`
  - Owner decision 2; `.kiro/specs/as3-coverage/design.md` D21 and its requirements were updated in `b93895a` and `5dce959`. The Shim class is `flash_utils_Proxy`; the Translator binds `extends Proxy` to it and lists a subclass's fields in `_proxyFixedNames`. Error numbers of the base methods are from memory, not measured (`65ec648`).
  - Commits: `65ec648`, `b93895a`, `5dce959`
  - Tests: `test/unit/flashProxy.test.ts`, `test/unit/proxyBase.test.ts`, `test/unit/forEachUntyped.test.ts`, `test/unit/shimMembers.test.ts`, `test/unit/shimMovieClip.test.ts`
  - _Requirements: 10.1, 10.2, 10.3, 10.4_

- [x] 17. Shim: `Microphone` as a muted stub, with its events
  - Owner decision 4. `ActivityEvent`, `StatusEvent` and `SampleDataEvent` exist as plain event classes. The commit notes that the robustness design table still lists `Microphone` under gap; it does not edit that spec.
  - Commits: `2dff278`
  - Tests: `test/unit/microphoneStub.test.ts`, `test/unit/apiStubs.test.ts`, `test/unit/flashApiTable.test.ts`, `test/unit/shimMembers.test.ts`, `test/unit/shimMovieClip.test.ts`
  - _Requirements: 11.1_

- [x] 18. Shim: stubs, constant classes and small classes that real games stop on
  - AS3 constant classes; `FrameLabel` and the context menu stubs; `ContextMenuEvent`, `Stage.quality` and Function-typed listeners; `LocalConnection.allowInsecureDomain`; `SoundLoaderContext`; filter value classes (not drawn); `Font`; `StyleSheet` and `TextField.styleSheet`; `DefinitionError`, `SecurityError`, `UninitializedError`, `VerifyError`; `Namespace` as a value; `IEventDispatcher` as a type and a token.
  - Commits: `616741e`, `c2b8e7b`, `ba489fc`, `a34345d`, `efeff46`, `4b52cbb`, `aa587c3`, `726bf6f`, `4d1512e`, `43f716e`, `ef2b7cb`
  - Tests: `test/unit/shimConstants.test.ts`, `test/unit/contextMenuEvent.test.ts`, `test/unit/apiStubs.test.ts`, `test/unit/filters.test.ts`, `test/unit/fontShim.test.ts`, `test/unit/styleSheet.test.ts`, `test/unit/errorsShim.test.ts`, `test/unit/namespaceShim.test.ts`, `test/unit/iEventDispatcher.test.ts`, `test/unit/flashApiTable.test.ts`, `test/unit/shimMembers.test.ts`, `test/unit/shimMovieClip.test.ts`
  - _Requirements: 11.2, 11.3, 11.4, 11.5_

- [x] 19. Shim: display object, container, MovieClip and Stage members
  - Child-order methods; `scenes`, `currentScene`, `Scene`; `null` scene in `goto`; `currentFrameLabel`; `localToGlobal` and `globalToLocal` on display objects and the Stage; `Stage.stage`; `tabChildren`; `for-in` lists only dynamic properties; `preventDefault`; `Stage.invalidate` and `render`; `drawRect`, curves, stage size and mouse coordinates; `TextFormat`, text field set-up, gradient fallback and `transform` (this commit also edits `.kiro/specs/as3-coverage/design.md`).
  - Commits: `5f5d740`, `d98ae1b`, `3ce37c6`, `3d16953`, `24ddc3d`, `6d9c7ce`, `922b176`, `b14fcb9`, `3a95af2`, `58f2d1d`, `343320a`, `97310ce`, `92b44c7`
  - Tests: `test/unit/containerOrder.test.ts`, `test/unit/movieClipScenes.test.ts`, `test/unit/gotoNullScene.test.ts`, `test/unit/currentLabel.test.ts`, `test/unit/localToGlobal.test.ts`, `test/unit/stageMembers.test.ts`, `test/unit/shimCommonGaps.test.ts`, `test/unit/forInDynamic.test.ts`, `test/unit/eventPreventDefault.test.ts`, `test/unit/stageInvalidate.test.ts`, `test/unit/textFormat.test.ts`, `test/unit/transform3D.test.ts`, `test/unit/convertModel.test.ts`, `test/unit/shimMembers.test.ts`, `test/unit/shimMovieClip.test.ts`
  - _Requirements: 12.1, 12.2, 12.3, 12.4, 12.5, 12.6, 12.7_

- [x] 20. Emit and Shim: class names for reflection
  - Emit registers Shim classes under their Flash names when code calls `getDefinitionByName`. `getQualifiedClassName` gives `pkg::Name` for game classes, and the qualified name wins over the Player's short registration.
  - Commits: `7cff367`, `1611264`, `97f17ef`
  - Tests: `test/unit/importCutRewrite.test.ts`, `test/unit/qualifiedNames.test.ts`, `test/unit/shimMovieClip.test.ts`
  - _Requirements: 13.1, 13.2_

- [x] 58. Shim: `Array.sortOn` and the sort option constants
  - mario_crossover_3 threw "_loc5_.sortOn is not a function" in `Games.generateGamesList`; `Level` calls `sortOn("yPenAmt", Array.NUMERIC)`. `template/shim/arrayExt.ts` adds `sortOn` to the JavaScript Array prototype (not enumerable) and the five constants to `Array`. One name or an array of names; one option value or an array with one per field.
  - From the AS3 documentation, not measured: the constant values, the ignored options array of another length, the `0` of `UNIQUESORT`, the index array of `RETURNINDEXEDARRAY`. Ours: with an options array those two flags are read from its first value; equal elements keep their order. `array.sort(Array.NUMERIC)` (the option form of `sort`) is not part of this task.
  - Commits: this commit
  - Tests: `test/unit/arraySortOn.test.ts` (new)
  - _Requirements: 18.10_

- [x] 59. Shim: `EventDispatcher.willTrigger`
  - angry-birds-online stopped on "willTrigger is not defined": the Shim had no such member, so the bare call in a class that extends EventDispatcher was left without `this.`. `willTrigger(type)` walks the object and its `parent` chain and answers true at the first listener for the type.
  - From the AS3 documentation, not read in Ruffle and not measured.
  - Commits: this commit
  - Tests: `test/unit/willTrigger.test.ts` (new)
  - _Requirements: 12.8_

- [x] 60. Shim: `DisplayObject.hitTestObject` and `cacheAsBitmap`
  - bloonstd4 calls `hitTestObject` and sets `cacheAsBitmap` in many places; neither was a Shim member. `hitTestObject(obj)` takes each object's `getBounds` box through its own transform and parent chain to stage coordinates and answers whether the two boxes overlap (boxes that only touch do not). An object without content gives false; `null` throws TypeError #2007. `cacheAsBitmap` is a stored Boolean behind an accessor, so `for-in` does not list it.
  - The boxes are those of `getBounds`: code-drawn graphics and text boxes are not counted (the existing Named_Limit `getBounds-content-ignored`), so an object drawn only by code hits nothing.
  - Whether Flash counts boxes that only touch, and the error for `null`, are from the AS3 documentation as remembered; not read in Ruffle, not measured.
  - Commits: this commit
  - Tests: `test/unit/hitTestObject.test.ts` (new)
  - _Requirements: 12.9_

- [x] 61. Shim: `DisplayObject.hitTestPoint`
  - Found while checking task 60 on bloonstd4: with `hitTestObject` there, the game runs (Play_Check v4: idle change 50.83, input change 52.61) and records 620 errors, the first "hitTestPoint is not a function" in a click listener. `hitTestPoint(x, y, shapeFlag = false)` tests the stage point against the box of task 60 (left and top edges inside, right and bottom outside).
  - `shapeFlag` true is not a shape test: the box is tested and Named_Limit `hitTestPoint-shapeFlag-box` is recorded. bloonstd4 calls it with two arguments only.
  - bloonstd4 rebuilt with this Shim, Play_Check v4: 0 errors, idle change 50.86, input change 52.61, 2140 colours.
  - Commits: this commit
  - Tests: `test/unit/hitTestObject.test.ts`
  - _Requirements: 12.10_

- [x] 68. Shim: `getBounds` gives edges on whole twips
  - mario_crossover_3 `CustomMovieClip.draw` reads `r = mc.getBounds(bitmap)` and builds `new BitmapData(r.width, r.height)`. The rectangle came back as 148, 217, 1.000061, 0.99988: the drift of the matrix product. BitmapData truncates 0.99988 to 0 and throws Error #2015. The clip is 1 by 1 pixel.
  - `contentBounds` (`template/shim/bounds.ts`, the routine behind `getBounds`) now rounds the four edges to whole twips (1/20 of a pixel) and takes the size from the rounded edges, so the size is a whole number of twips as well. An edge that rounds to zero from below is 0, not -0.
  - Not changed: `width` and `height` of a display object, `hitTestObject` and `hitTestPoint` (they use the same content routine and are not rounded), and `getRect`, which is not a Shim member.
  - Not checked against Flash or read in Ruffle: that Flash rounds to the nearest twip here (and not down or up), and whether it rounds at each level of the parent chain. The line is under "Not yet verified" in `flash-behaviour.md`.
  - Converted games with this Shim, Play_Check v4: bloonstd4 0 errors, idle change 50.84, input change 52.62, 2140 colours (as before). mario_crossover_3 still stops earlier, at the `STAT_VEC[i][obj]` Dictionary read (Translate), so `CustomMovieClip.draw` was not reached in this build and the #2015 fix is shown by the unit test only.
  - Commits: this commit
  - Tests: `test/unit/getBounds.test.ts` (three cases added)
  - _Requirements: 12.11_

- [x] 72. Shim: `Array.sort` takes the AS3 options
  - mario_crossover_3 `CustomMovieClip.removeObjsFromFrames` calls `param2.sort(Array.NUMERIC)`. JavaScript's sort takes a function only and threw "The comparison function must be either a function or undefined: 16".
  - `template/shim/arrayExt.ts` replaces `Array.prototype.sort` (not enumerable, as `sortOn`). `sort(options)` compares the elements themselves under the options; `sort(compare, options)` uses the function, and DESCENDING, UNIQUESORT and RETURNINDEXEDARRAY still apply. Both share `sortWith` with `sortOn`, so the options mean the same in all three. `sort()` and `sort(compare)` go straight to the built-in sort and are unchanged; typed arrays are not touched.
  - Type declarations: two overloads on the global `Array<T>`, so the call type-checks in an emitted project. Translate is not changed: the call is emitted as written.
  - From the AS3 documentation, not read in Ruffle and not measured: the two call forms and what each option does. Ours: equal elements keep their order. The line is under "Not yet verified" in `flash-behaviour.md`.
  - Not run: a conversion of mario_crossover_3 (the round was running on this Mac); the fix is shown by the unit tests.
  - Commits: this commit
  - Tests: `test/unit/arraySort.test.ts` (new), `test/unit/arraySortOn.test.ts` (unchanged, still passes)
  - _Requirements: 18.11_

- [x] 78. Shim: `flash.geom.Rectangle` has all its members
  - mario_crossover_3 stopped on `copyPixels(src, rect, r.topLeft)`: `topLeft` was undefined. The Shim's Rectangle had the four edges, `intersection`, `intersects` and `offset` only. The converted game also uses `contains`, `union`, `clone` and `bottomRight`.
  - `template/shim/Rectangle.ts` adds `topLeft`, `bottomRight` and `size` (a new Point on each read, with setters: `topLeft` moves the corner and keeps the opposite one, `bottomRight` and `size` change the size), `contains`, `containsPoint`, `containsRect`, `union`, `clone`, `equals`, `isEmpty`, `setEmpty`, `setTo`, `copyFrom`, `inflate`, `inflatePoint`, `offsetPoint` and `toString` ("(x=1, y=2, w=3, h=4)").
  - Edge rules, from the AS3 documentation, not read in Ruffle and not measured: `contains` takes the left and top edges and leaves out the right and bottom ones; a rectangle is empty when its width or height is 0 or less; `union` with an empty rectangle gives a copy of the other; `containsRect` allows the inner rectangle's right and bottom edges on the outer ones. The lines are under "Not yet verified" in `flash-behaviour.md`.
  - mario_crossover_3 converted with this Shim, Play_Check v4: the picture is no longer blank (11 colours, idle change 3.33; it was 2 colours and 0). It stops next in `LevelGraphicLayerContainer.setBackgrounds`: `Array.from(BackgroundInfo.getBgSetItem(...))` gets null ("object null is not iterable"), a Translate or game-data matter, not a Rectangle one.
  - Commits: this commit
  - Tests: `test/unit/rectangleMembers.test.ts` (new), `test/unit/rectangle.test.ts` (unchanged)
  - _Requirements: 9.8_

- [x] 79. Translate: a class prints as `[class Name]`
  - mario_crossover_3 stopped in `LevelGraphicLayerContainer.setBackgrounds`: `Vector.<Background>(BackgroundInfo.getBgSetItem(...)).concat()` got null ("object null is not iterable"). `BackgroundInfo.BG_SET_ARR` was empty. `addBg` files each background class under the skin, theme and set numbers that `StringUtils.readClassData` reads from `Class(c).toString()`: it cuts `STR_TRIM_LENGTH` = 22 characters (`[class BackgroundInfo_`) and parses `bg_016_08_01_00`. A JavaScript class prints its source, so every number was 0, everything went under theme 0, `getBg(0, THEME_MIN = 1, SET_MIN = 1)` found nothing and `addFirstBgSets` added no set. Not a for-each over null and not a data matter: the theme (1) and `THEME_RECT_VEC` were right.
  - Every translated class now ends with `static { Object.defineProperty(this, "toString", { value: () => "[class Name]", writable: true, configurable: true }); }`, with the unqualified AS3 name written as text (minification safe, as D34). `C.toString()`, `String(C)` and concatenation give the Flash text. A class that declares its own static `toString` keeps it and gets nothing. The string of an instance is unchanged.
  - The committed `clickgoto` and `tweendemo` translated fixtures gain the line in each class; `test/unit/fieldInitOrder.test.ts` now checks that a class extending nothing has no prototype defaults rather than no `static` block.
  - Commits: this commit
  - Tests: `test/unit/classToString.test.ts` (new): the emitted name, `toString`/`String()`/concatenation parsed as `readClassData` does, a declared static `toString` kept, an instance string unchanged
  - _Requirements: 13 (no criterion names the class string yet)_

- [x] 80. Translate: a field written before `super()` is seen by the base constructors
  - Owner decision 15 ("Yes, approve it"), Requirement 18.6 as amended, real-games design D42. mario_crossover_3 `Bass` runs `inheritedForceShortClassName = "MegaMan"; super();`, and the `CustomMovieClip` constructor reads the field to pick `MovieClipInfo.MegaManMc`. Held until after the call, the field was null, the master was built from `this` (a Sprite), `MegaManBase.mcReplacePrep(null)` threw, the player was never made, and `checkCollisions` threw on every tick.
  - For each field a constructor writes in the statements it runs before `super(...)`, the member tables say whether it is a field of the class itself or of a translated ancestor (`preSuperField` in `src/translate/rewrite.ts`). An accessor, a Shim member or an unknown name keeps the old form. The constructor pushes `{ p: new.target.prototype, v }` onto the field's stack before the call and pops it after. It then assigns the field: always for its own field; for an inherited field only when the instance has no own value (a base constructor that wrote it keeps its value). The class's `static` block installs, once, the stack (shared along the chain when an ancestor made one) and an accessor on its prototype. The getter gives the newest entry for the instance's own prototype, else the value without it (a D42 constant default or fresh collection, or the inherited value). The setter makes an own property.
  - Named limits (18.6): a thrown `super()` leaves its entry, read only for later objects of that exact class before they push their own; a conditional write that did not run is still assigned after the call as `undefined`.
  - Commits: this commit
  - Tests: `test/unit/preSuperFieldVisible.test.ts` (new): the base constructor and a method it calls see the value; a base write during the call stays; an own field with a D42 default takes the written value; two writers of one chain give the inner write; an object of another class built during the call does not see it; fallback to the D42 constant default and fresh collection; an accessor keeps the old form; the stacks are empty afterwards. `test/unit/preSuperStatements.test.ts` unchanged.
  - _Requirements: 18.6_

- [x] 81. Translate: statements before `super()` that need no `this` run first when a later one needs it
  - Owner decision 18 ("Yes, approve it"), Requirement 18.6 as amended again. mario_crossover_3 `SubMc` (the base of `MegaManArm`) runs `this.parChar = param1; this.charNum = param1.charNum; param1.addSubMc(this); super();`. The third statement passes `this`, so all three ran after the call; the `CustomMovieClip` constructor reached `SubMc.gotoAndStop` through `finalCreateMaster` and read `this.parChar.replaceColor` while `parChar` was unset. `new MegaManArm` threw, `Bass` with it, and the level had no player.
  - `preSuper` in `src/translate/emitTs.ts` now emits the statements one by one and splits at the first one in which `this` or `super` is left after the field rewrite. The ones before it run before the call; their written fields are shown to the base constructors as in Task 80. That statement and every one after it are emitted after the call, after the field assignments, in their order. When the first statement needs `this`, all of them run after the call, as before.
  - Commits: this commit
  - Tests: `test/unit/preSuperSplit.test.ts` (new): the order of the emitted statements; the base constructor reads the fields the first statements wrote, the `this` statement and the one after it run after the call; a constructor whose first statement needs `this` keeps the old order. `test/unit/preSuperStatements.test.ts` and `test/unit/preSuperFieldVisible.test.ts` unchanged.
  - _Requirements: 18.6_

- [x] 82. Translate and Emit: `describeType` lists public variables
  - Owner decision 16 ("Yes, build it"), Requirement 18.8 as amended, real-games design D39. bloons-tower-defense-5 `ObjectHelper.clone` copies an object by walking `describeType(obj).variable` and `.accessor`; the list had constants only. The number 81 is left free: 80 and 81 were in use on another branch when this task was written.
  - `publicConstants` in `src/translate/planTranslate.ts` records every public field of a class, a variable marked `variable`. `src/emit/planEmit.ts` writes the mark as the fourth value of the row and the `describeType` function writes `<variable name="..." type="..."/>`: for a class its static variables, for an instance its own and those of its translated bases. Private, protected and internal fields are not listed. `declaredBy` and metadata are not written. The Named_Limit `describeType-constants-only` keeps its id; its text now names what is left out: methods, instance accessors, the prototype accessor, metadata and factory.
  - bloons-tower-defense-5, Play_Check v4, with this and task 83: 13 colours (10 before), idle change 0.02, input change 0.02, 2 errors. It stops next in `SpecialtyFactory.init`: "Cannot read properties of null (reading 'pierce')". The cloned weapon is empty, because the weapon classes hold their values in private fields behind public `get`/`set` pairs and `clone` copies those through `describeType(obj).accessor`, which Requirement 18.8 leaves out for an instance. Listing instance accessors is a rule change and is not made here.
  - Commits: this commit
  - Tests: `test/unit/describeTypeVariables.test.ts` (new): static and instance variables, inherited ones, private ones left out, a clone helper that copies through the list; `test/unit/describeTypeConstants.test.ts` (the recorded list now holds the variable)
  - _Requirements: 18.8_

- [x] 83. Translate: a Dictionary reached from a static field of a class gets the Map rewrite
  - bloons-tower-defense-5 stopped in `SpecialtyFactory.init` on `Main.instance.towerFactory.weapons["tackWeapon"]` ("Cannot read properties of undefined (reading 'projectile')"): `weapons` is a Dictionary, filled with `set` in `TowerFactory`, and this read was left as index syntax, so it gave undefined before `ObjectHelper.clone` ran. The receiver chain of as3-coverage D10 started at `this`, a local or a field of the class only.
  - `baseReceiver` in `src/translate/rewrite.ts` now also starts a chain at `Cls.field`, with Cls a class of the program and field one of its statics with a declared type. The `.field` and `[index]` steps after it are the existing ones. A local or parameter that hides the class name, an untyped static, and a chain that does not end at a Dictionary keep index syntax.
  - bloons-tower-defense-5 after this: the read gives the weapon and the game stops where task 82 says.
  - Commits: this commit
  - Tests: `test/unit/dictionaryStaticChain.test.ts` (new): read and store through `Main.instance.factory.table`, a static Dictionary of another class, and the three cases that keep index syntax
  - _Requirements: 13 (the Dictionary rule is as3-coverage Requirement 13.2)_

- [x] 84. Translate and Emit: `describeType` of an instance lists its public accessors
  - Owner decision 17 ("Yes, approve it"), Requirement 18.8 as amended, real-games design D39. After tasks 82 and 83, bloons-tower-defense-5 `ObjectHelper.clone` returned an empty weapon: its classes hold their values in private fields behind public `get`/`set` pairs and `clone` copies them through `describeType(obj).accessor`.
  - `publicConstants` in `src/translate/planTranslate.ts` records public instance accessors as it records the static ones, with the static flag false (a static and an instance accessor of one name are two entries). The `describeType` function in `src/emit/planEmit.ts` writes them for an instance, walking the class and its translated bases: a name is listed once, a getter and a setter declared in different classes of the chain give `readwrite`, and `declaredBy` is the most derived class that declares one. Private, protected and internal accessors are not listed. The Named_Limit `describeType-constants-only` keeps its id; its text now leaves out methods, the accessors of a Flash base class, the prototype accessor, metadata and factory.
  - Expectations changed with the rule, not weakened: `describeTypeConstants.test.ts` and `describeTypeVariables.test.ts` now expect the instance accessor of their fixtures in the recorded list, and one accessor (it was none) for an instance.
  - bloons-tower-defense-5, Play_Check v4: the clone now carries its values and the game passes `++clone.projectile.pierce`. It stops next on `getDefinitionByName("Array")` (task 85).
  - Commits: this commit
  - Tests: `test/unit/describeTypeAccessors.test.ts` (new): the recorded list, own and inherited accessors with the four attributes, a getter and a setter in different classes, static against instance, a clone helper that copies through the list, the Named_Limit text, a value of no translated class
  - _Requirements: 18.8_

- [x] 85. Shim: `getDefinitionByName` finds the top-level classes
  - bloons-tower-defense-5 `ObjectHelper.clone` makes the copy of any value with `new (getDefinitionByName(getQualifiedClassName(value)) as Class)()`. For an Array the name is "Array" and the lookup threw "Error #1065: Variable Array is not defined", because only registered classes were found.
  - `template/shim/utils.ts`: after the registry, `getDefinitionByName` looks in a fixed table of the top-level classes that are JavaScript's own here (Array, Object, String, Number, Boolean, Date, RegExp, Error, Function, Math). A registered class wins. `hasDefinitionNamed` (ApplicationDomain.hasDefinition) says true for them. A name in neither still throws Error #1065. No new export, so the pinned Shim lists do not change.
  - That Flash finds these classes by name is from the AS3 documentation of `getDefinitionByName`, not read in Ruffle and not measured; the line is under "Not yet verified" in `flash-behaviour.md`.
  - bloons-tower-defense-5, Play_Check v4, with tasks 82 to 85: 13 colours, idle change 0.02, input change 0.02, 2 errors; `SpecialtyFactory.init` no longer throws. It stops next in `utils.Timer.start`: "Cannot read properties of undefined (reading 'addProcessable')". `Main.instance.level` is not set yet when a class with a field `= new Timer(...)` is constructed from an `initialise` call under the `addedToStage` listener; the Timer constructor calls `start`, which reads `Main.instance.level`. Why Flash has a level there was not found; not fixed here.
  - Commits: this commit
  - Tests: `test/unit/definitionTopLevel.test.ts` (new): the ten classes, an empty copy of an Array and of an Object through the name of the value, `hasDefinitionNamed`, Error #1065 for an unknown name, a registered class first
  - _Requirements: 18 (no criterion names the top-level classes yet)_

- [x] 86. Translate: a Flash class written with its package is the Shim's class, beside a program class of that name
  - bloons-tower-defense-5 stopped in `utils.Timer.start` ("Cannot read properties of undefined (reading 'addProcessable')"). Not an order or timing difference from Flash. `levels.Level` declares `cashTimer:flash.utils.Timer = new flash.utils.Timer(100,1)` and the game has its own `utils.Timer`, whose constructor calls `start()`, which reads `Main.instance.level`. The Translator wrote the Flash name as the bare `Timer`, which the file binds to the game's class, so `new Level()` built a game Timer before `Main.instance.level` was assigned. Flash builds a `flash.utils.Timer` there, which touches nothing.
  - Two faults in one place. `collectReferences` in `src/translate/rewrite.ts` recorded `flash.pkg.Name` as the bare name `Name`, which can bind a class of the program; and both it and the expression rewrite took the last segment of the chain as the class, so `flash.events.TimerEvent.TIMER` (last segment `TIMER`) was left as written, a `flash` that does not exist at run time.
  - Now the class is the first segment after `flash` that starts with a capital (`flashClassSegment`), a member read after it stays, and the name is kept apart from the bare names (`FileReferences.flashNames`). `src/translate/translate.ts` imports the Shim class under its own name, or as `Name as Shim_Name` when the file declares or imports a program class under that name; the expression rewrite and the type rewrite (`flashTypeBinding`) write that binding. `createImportLines` records the alias.
  - Not done: the call form `flash.utils.Timer(x)` as a cast still gives a call of the class. No file of this game has it.
  - bloons-tower-defense-5, Play_Check v4: 12 colours, idle change 0.02, input change 0.02, 2 errors, type-error places 183 to 181. It stops next in `gui.ingame.NeutralState`: "Cannot read properties of undefined (reading 'changeState')". The constructor runs `this.childState.changeState(...)` before `super()`, and `childState` has the initialiser `new Machine()`. The pre-`super()` form (task 80, Requirement 18.6) reads the field from a local `__pre_childState` that is never given the initialiser's value. Flash runs field initialisers before the constructor body, so the field holds a Machine there. Not fixed here: it is the pre-`super()` rule, which another branch is changing.
  - Commits: this commit
  - Tests: `test/unit/flashQualifiedShimClass.test.ts` (new): the Shim class under `Shim_Name` beside a program class of the name, `new`, a static read with its member name, the type, the program class under its bare name, and the plain binding where no program class has the name
  - _Requirements: 17 (no criterion names a Flash class written with its package yet)_

- [x] 87. Translate: `x is Class(c)` tests against the class the expression gives
  - mario_crossover_3 stopped in `CustomMovieClip.removeObjsFromFrames`, reached from `new Bass` through `finalCreateMaster` and `setObjsToRemoveFromFrames`: "((typeof _loc12_) === "function") is not a function". The source reads `_loc12_ == param1 || param1 is Class && _loc12_ is Class(param1) || ...`. The rewrite of `is` took `Class` as the type, wrote the function test for it and left `(param1)` after it as a call on the boolean.
  - `typeOperator` in `src/translate/rewrite.ts`: when the type after `is` or `instanceof` is followed by `(`, the right operand is an expression that gives the class, and the test is `isInstanceOf(x, <expr>)`. For the cast `Class(c)` the expression is `c`, as Requirement 14.1 reads a `Class(x)` call as a cast. `x is Class` alone keeps the function test.
  - mario_crossover_3, Play_Check v4, before (`0c5b82a`) and after: errors 2275 to 2203, idle change 29.57 to 29.55, input change 0.04 to 0.30, 14 colours. Level 1-1 draws, with no player. The next stop is "frame is outside of range" in a `addedToStage` listener; not traced in this task.
  - Commits: this commit
  - Tests: `test/unit/isClassExpression.test.ts` (new): the emitted `isInstanceOf(o, p)`, `is Class` alone unchanged, and at run time a class, a name and another value, and the `instanceof` form
  - _Requirements: 14.1_

- [x] 88. Translate: a field read before `super()` starts with its initialiser's value
  - Owner decision 19 ("Yes, approve it"), Requirement 18.6 as amended, real-games design D42, breadth design D42 (exception). bloons-tower-defense-5 `gui.ingame.NeutralState` declares `public var childState:Machine = new Machine();` and runs `this.childState.changeState(new TowerNotSelectedState(m), null);` before `super(m)`. The statement ran before the call with the local `__pre_childState`, which had no value ("Cannot read properties of undefined (reading 'changeState')").
  - `preSuper` in `src/translate/emitTs.ts` now finds, statement by statement, each field whose first use is a read (a compound assignment or `++` counts as a read) and asks `preSuperStart` for its value. A field of the class with a scalar literal initialiser or a type default: the local is declared with that constant. A field of the class with a computed initialiser: the local is declared with the initialiser, the field counts as written (stack entry during the call, assigned after it) and the field is emitted as `declare`, whether it comes before or after the constructor in the source, so the initialiser runs once. An initialiser whose text still holds `this` or `super`, or that cannot be translated: the statement that reads the field is the first that needs `this`, and it and the later ones run after the call (decision 18). An inherited field: its scalar literal initialiser or type default from the member tables (`instanceConstants`, `instanceStartValue` in `src/translate/memberTables.ts`, the `inheritedStartValue` hook). A Shim member, an accessor, a D38 child field and a D14 hoisted field keep the old form.
  - When the constructor is rolled back as unsupported, the field lines it changed are put back.
  - Design text changed in this commit: D42 said the inherited value is read from the prototype chain at run time; a base class that extends nothing has no prototype default, so the value comes from the member tables instead.
  - Named limits: the other initialisers of the class still run when `super(...)` returns, after this one (AS3 runs them in declaration order); an own field that an override called by a base constructor writes during the call is assigned the initialiser's value again after it, as a field the constructor wrote is (18.6).
  - bloons-tower-defense-5, Play_Check v4: 707 colours (12 before), idle change 0.02, input change 1.59 (0.02 before), 1 error (2 before). The menu scene draws (sky, hills, monkey, "Logging In..."). The one error is an `ioError` listener: "Error #2124: Loaded file is a SWF that was not converted", a load of a SWF outside the file; the game waits at "Logging In...". Not traced here.
  - mario_crossover_3, Play_Check v4, against task 87's numbers: 14 colours, idle change 29.55 (the same), input change 0.29 (0.30), errors 2221 (2203); the first error is the same "frame is outside of range" in an `addedToStage` listener. Six locals of that game now start with a value, among them `level` of `LevelSelectMenu` (`Level.levelInstance`). Why the error count is 18 higher was not traced; a baseline run on the same base was not made.
  - Commits: this commit
  - Tests: `test/unit/preSuperFieldInit.test.ts` (new): the game's form; the initialiser runs once and the object stays in the field; the base constructor sees it; a constant, a type default and a compound assignment; the emitted `declare` and local; a constructor before its field; an initialiser that needs `this`; an inherited constant, computed and plain field. `preSuperFieldVisible`, `preSuperSplit`, `preSuperStatements` unchanged.
  - _Requirements: 18.6_

- [x] 89. Translate: an `undefined` argument is `null` in an Object- or class-typed parameter
  - Owner decision 20 ("Yes, approve it"), Requirement 14.6. mario_crossover_3 stopped in `new Link` with "frame is outside of range": `Link.SHIELD_REMOVE_ARR` holds an `undefined`, and `CustomMovieClip.convFrameToInt(param1:Object)` reads `labObj[param1]`. AVM2 coerces the argument to `null`, so Flash reads the key `"null"`, set for the unlabelled frames; ours read `labObj["undefined"]`, got 0 and threw.
  - `functionNode` in `src/translate/emitTs.ts`: every method, accessor, constructor and package-level function starts, for each parameter declared with a type other than `*`, `int`, `uint`, `Number`, `Boolean` and `void` and without a default, with `if (p === undefined) p = null!;`, before the existing int, uint and XML-to-String lines. A rest parameter and an untyped one are left as they are.
  - The committed `clickgoto` and `tweendemo` translated fixtures gain the line for their event parameters.
  - mario_crossover_3, Play_Check v4, `96d5949` and with this: errors 2203 to 0, colours 14 to 4, idle change 29.55 to 0.02. The screen is black but for one small sprite at the top left, and nothing is reported. Not traced here: with every new entry line taken out of the built bundle the picture of `96d5949` came back, and a bisection of the lines was too slow to finish. The GameMusicEmu cut stops `SoundManager.recordNextSnd` at start, before `openingLogosEnd` (Task 90).
  - Commits: this commit
  - Tests: `test/unit/paramUndefinedNull.test.ts` (new): an Object parameter given `undefined` reads `obj[null]`; Object, String, Array and class parameters get `null`; Number, Boolean, int, `*` and untyped ones do not; a default and a rest parameter are kept; a setter argument; the emitted line
  - _Requirements: 14.6_

- [x] 90. Translate: the cut GameMusicEmu records silence
  - Owner decision 21 ("Yes, approve it"), Requirement 24.4 as amended, design D38. mario_crossover_3 `SoundManager.playEmulatedSfx` records each sound effect through `GameMusicEmu.recordTrack` into a new ByteArray and throws "what the hell" when it stays empty. Uncaught, the throw ended `Level.gameLoop` (Level.as, `playStoredSounds`) on every tick with a queued sound, before the level and area changes and `GAME_LOOP_END`, and stopped `recordNextSnd` at start, before `openingLogosEnd`.
  - A row of `CLASS_CUTS` in `src/translate/classCuts.ts` may now give AS3 bodies for named methods of the stand-in (`bodies`). GameMusicEmu's `recordTrack(buf, ms)` grows the buffer from its position by msToBytes(ms) zero bytes (352800 bytes a second, rounded to a whole 8-byte sample), or one sample for 0 ms, through `ByteArray.length`, then sets the position to 0. Every other method keeps its neutral body. Nothing plays.
  - `getDefinitionByName("com.smbc.sound." + name)` in `playStoredSounds` runs only for an effect whose type is `BT_OVERRIDE`; no row of `MusicInfo` has that type, so the cut data package `com.smbc.sound` is never looked up there.
  - mario_crossover_3, Play_Check v4, with Task 89 and this: errors 0, colours 4, idle change 0.01, input change 0.07. Not seen in the game yet: it stops before any sound, at `ScreenManager.showOpeningLogos`, which opens `NotConnectedMessageBox` ("Could not download required data...") because `OnlineData` could not load `http://data.explodingrabbit.com/super-mario-bros-crossover/data.txt.gz` (Named_Limit `url-refused`, owner decisions 6 and 10). That stop was hidden before Task 89 by the throw in `new Link`; a bisection of the built bundle put the change of picture on the entry line of `convFrameToInt`.
  - Commits: this commit Follow-up commit: `ClassCutRule` declares the `bodies` field (the type check failed without it; the tests do not type-check).
  - Tests: `test/unit/cutSilentRecord.test.ts` (new): the stand-in's `recordTrack` body, 1000 ms is 352800 bytes and the position is 0, rounding to a whole sample and one sample for 0 ms, appending after the buffer's contents, no buffer; `test/unit/classCuts.test.ts` unchanged
  - _Requirements: 24.4_

- [x] 91. Template: a loading panel on the game page until the first frame
  - Owner decision 22, Requirement 26, design D43. The page of a converted game was blank from the first paint until the game drew, and a load that failed left it blank.
  - `template/index.html` holds the panel (`#swf-resurrect-loading`: name, step line, bar, count, error line) as plain HTML and inline CSS in the site's colours, so it paints before the game code arrives. The inline script puts the page title in it, hides it with `?timelineOnly`, and writes a failure into it: the Load_Error_Report it already made, and a script file that could not be fetched.
  - `template/runtime/loadingPanel.ts` (new): `LoadingPanel` (`setTotal`, `setStep`, `loaded`, `fail`, `remove`) and `countLoadItems`. The total is the scene file, each shape, each bitmap symbol, each embedded bitmap and each embedded binary. No clock: the bar moves only when a file is handled.
  - `loadScene`, `loadPlacedBitmaps`, `loadEmbeddedBitmaps` and `loadEmbeddedBinaries` take an optional callback, called once per item. `template/src/main.ts` drives the panel from them, calls `fail` when the load or the boot throws, and removes the panel after the first `app.render()` (when the Player is built with `?play=1`).
  - The name: Emit writes `<title>` (`withTitle` in `src/emit/planEmit.ts`) from the new `--title` of the CLI, else the SWF's file name without `.swf`. The web server passes the uploaded file's name.
  - Named limits: while the game code is fetched the bar is empty and there is no count, since the page cannot know that file's size; an image that fails to decode still counts as handled (the game runs without it, as before); a game that never draws a frame keeps the panel, so Play_Check may read it as stuck where it read blank; a conversion served from the web cache keeps the name it was converted with.
  - duck-life-4, Play_Check v4 with the panel: ALIVE, 226 colours, idle change 4.16, input change 45, 0 errors. On a connection slowed to 1500 kbps the panel showed "Loading the game code", "Loading the scene", "Loading shapes" with "515 of 1743 files", and was gone when the game drew. With shape files answering 404 it stayed with "Loading failed: Shape asset 10.shape.json failed to load: HTTP 404". No other game was converted for this task.
  - Commits: this commit
  - Tests: `test/unit/loadingPanel.test.ts` (new): the count of items; step, bar and count; no clock in the module or the page; removed once; a failure stays with the file and the error; a page without the panel; the loader callbacks; a whole load fills the bar; the page's markup, no outside host, `?timelineOnly`, a script that fails to load; `withTitle` escaping; `--title` in the CLI and the server's arguments.
  - _Requirements: 26.1, 26.2, 26.3, 26.4, 26.5, 26.6, 26.7_

- [x] 92. Template: the game page loads its files several at a time
  - Owner decision 23 ("Yes, approve it"), Requirement 26.8, design D44. The pacman test file, opened from the live site, showed "Loading shapes" for about 16 seconds: `loadScene` awaited each of its 54 shape files before asking for the next, one round trip (about 0.2 s) each. `loadPlacedBitmaps`, `loadEmbeddedBitmaps` and `loadEmbeddedBinaries` did the same.
  - `template/runtime/fetchPool.ts` (new): `startInOrder(items, load, limit = 8)` starts the loads with at most 8 open and returns one promise per item, in the list's order, that resolves to the value or the error and never rejects.
  - The four loaders start every fetch (and parse or decode) through it, then await the results in order: `backend.loadShape`, the maps, the Named_Limits and the panel callback happen in the same order as before, and a failing shape reports the first failure in scene order with the same message. The emitted project is type-checked without strictNullChecks, where `!got.ok` does not narrow, so the loader tests `got.ok === false`.
  - pacman, built locally from this commit and from `96ee8e3`, served with 200 ms of added latency: first frame after 3.8 s instead of 13.0 s (two runs each), the same title screen, no page error.
  - Play_Check v4, six games converted with this commit (`results/r12par.tsv`): duck-life-4, happy-wheels, pacman, age-of-war and interactive-buddy ALIVE with 0 errors; bloons-tower-defense-5 ALIVE with its 1 known error (the splash SWF loaded from its own bytes, a named limit). No game lost its verdict.
  - Commits: this commit
  - Tests: `test/unit/parallelLoad.test.ts` (new): at most the limit open and outcomes in list order; an error thrown before a promise; an empty list; `loadScene` with 20 shapes opens 8 requests and calls `loadShape` and the callback in scene order; the first failing shape in scene order is reported when a later one fails sooner; `loadPlacedBitmaps` keeps the symbol order and counts a failed image. `test/unit/loadingPanel.test.ts` unchanged.
  - _Requirements: 26.8_

### Block D: Translate fixes

- [x] 21. Translate: casts, type tests and primitive constructors
  - Call-form casts; `Class(x)` and `Function(x)` and `flash.*` class chains; `x is int` and the other primitives; `x as C` null on mismatch (owner decision 1, with the breadth spec texts D33 and Requirement 27.3 updated in `f6625c3` and `d090236`); `new Number()` and the like; coercion into `int` and `uint` slots.
  - Commits: `bcf5be6`, `2df05e8`, `f52a061`, `b8eedbc`, `f6625c3`, `d090236`, `3446c87`, `66591d8`
  - Tests: `test/unit/rewrite.test.ts`, `test/unit/classCastFlashChain.test.ts`, `test/unit/isPrimitive.test.ts`, `test/unit/interfaces.test.ts`, `test/unit/newPrimitive.test.ts`, `test/unit/intStoreCoercion.test.ts`, `test/unit/planTranslate.test.ts`, `test/unit/functionExpr.test.ts`, `test/unit/switchTry.test.ts`, `test/unit/vectorLiteralDictInc.test.ts`
  - _Requirements: 14.1, 14.2, 14.3, 14.4, 14.5_

- [x] 22. Translate: `switch`, `try`, function expressions, local functions, `this`, dropped locals
  - The generator of the translate property test now marks only `with`, `delete` and E4X as unsupported (`51552f1`).
  - Commits: `2a6dd87`, `2df2ae4`, `2fdebd0`, `9f25ee9`, `51552f1`, `82c6189`, `3309f4e`, `5b84920`
  - Tests: `test/unit/switchTry.test.ts`, `test/unit/scanner.test.ts`, `test/unit/functionExpr.test.ts`, `test/unit/arrayBags.test.ts`, `test/unit/functionExprThis.test.ts`, `test/unit/droppedDeclUses.test.ts`, `test/unit/translationReport.test.ts`, `test/property/gen/genAs3.ts`
  - _Requirements: 15.1, 15.2, 15.3, 15.4_

- [x] 23. Translate and Emit: load order of modules
  - Import cycles that a static initialiser closes are cut; lazy static initialisers, labels and `int` constants; a file with no export of its own name is left out of the registry; package-level declarations; `yield` and `await` as `name$`; constant field initialisers before `super()` (breadth D42, added to `.kiro/specs/breadth/design.md` in `57fd774`).
  - Commits: `985c37c`, `8a0ab80`, `8f7a253`, `9bf1f1e`, `7e575dc`, `57fd774`
  - Tests: `test/unit/importCutRewrite.test.ts`, `test/unit/initHazards.test.ts`, `test/property/initHazards.property.test.ts`, `test/unit/labelsIntConstants.test.ts`, `test/unit/rewrite.test.ts`, `test/unit/emit.test.ts`, `test/unit/emitTranslated.test.ts`, `test/unit/packageLevel.test.ts`, `test/unit/moduleReserved.test.ts`, `test/unit/fieldInitOrder.test.ts`, `test/unit/privateMemberRename.test.ts`, `test/unit/translateChildFields.test.ts`
  - _Requirements: 16.1, 16.2, 16.3, 16.4, 16.5, 16.6_

- [x] 24. Translate: names and imports
  - Package-block imports win; the only class of a name binds; copies of one class bind the first; user namespaces are public and `ns::x` is `x`; a method read through a typed `this` alias is bound; `[Embed]` asset classes are kept.
  - Commits: `e2cb80d`, `a043880`, `844e73d`, `879f2c8`, `0647742`, `6e4400e`, `f30339d`
  - Tests: `test/unit/importPlan.test.ts`, `test/property/importPlan.property.test.ts`, `test/unit/ambiguousCopies.test.ts`, `test/unit/userNamespaces.test.ts`, `test/unit/translationReport.test.ts`, `test/unit/methodValueAlias.test.ts`, `test/unit/embedAssetSeed.test.ts`
  - _Requirements: 17.1, 17.2, 17.3, 17.4, 17.5, 17.6_

- [x] 25. Translate: Vector, Dictionary, untyped loops and the E4X boundary
  - Vector literals and `++` on a Dictionary index; loops over a Dictionary; `for each` over an untyped value; `Vector.<T>` as a value is `Array` and E4X fails per statement; a class that extends Dictionary is a Dictionary; an E4X XML literal is one token.
  - Commits: `8011d9a`, `215d5f0`, `4d67a52`, `48da7e4`, `3880c47`, `69912af`
  - Tests: `test/unit/vectorLiteralDictInc.test.ts`, `test/unit/forEachUntyped.test.ts`, `test/unit/vectorValueE4x.test.ts`, `test/unit/dictionarySubclass.test.ts`, `test/unit/xmlLiteralToken.test.ts`
  - _Requirements: 18.1, 18.2, 18.3, 18.4_

- [x] 26. Translate: code that FFDec writes for obfuscated files
  - Escaped names become identifiers (`src/convert/ffdecNames.ts`); `§§` forms stay statement gaps; unwritten guard registers are declared and a guarded `super()` is moved (`src/translate/registers.ts`); `_temp_1.super.x` is `super.x`.
  - Commits: `fd9e187`, `1a609a8`, `e93add4`, `12e9154`
  - Tests: `test/unit/ffdecNames.test.ts`, `test/unit/obfuscatorGuards.test.ts`, `test/unit/tempSuperAssign.test.ts`
  - _Requirements: 19.1, 19.2, 19.3, 19.4_

- [x] 49. Translate: `for each` over null walks nothing
  - AS3 ends a `for each` or `for in` over null or undefined without an error; the emitted `for…of` threw ("this.towerlist is not iterable" in bloonstd4, round 10). A typed `for each` now walks `(o ?? [])`, and a Dictionary loop `(d?.values() ?? [])` or `(d?.keys() ?? [])`. `for each` over `this` is unchanged.
  - Commits: this commit
  - Tests: `test/unit/forEachNull.test.ts` (new), `test/unit/rewrite.test.ts`, `test/unit/forEachUntyped.test.ts`, `test/unit/labelsIntConstants.test.ts`, `test/unit/dictionarySubclass.test.ts`, `test/unit/vectorLiteralDictInc.test.ts`, `test/support/e4xHarness.ts`
  - _Requirements: 18.5_

- [x] 50. Translate and Emit: statements before `super(...)` run before it
  - AS3 lets a constructor compute the arguments of `super(...)` first. The emitter put every statement after the call, so a local the call reads was still null. bloons-tower-defense-5 then threw "RemoteAPI::RemoteAPI( ) - required argument was null" in `NK_LoginSystem` and `Kong_LoginSystem` (round 10).
  - The statements before the call now stay before it when, with `this.f` read and written through `__pre_f` locals, no `this` or `super` is left. A written field is assigned after the call. Otherwise the old order is kept. A class whose super arguments read a field (D14) is unchanged.
  - Commits: this commit
  - Tests: `test/unit/preSuperStatements.test.ts` (new)
  - _Requirements: 18.6_

- [x] 51. Translate: `break` to a label that is nowhere around it is a statement gap
  - FFDec writes `break loop1;` with no `loop1` label for some obfuscated methods (papasfreezeria `iceGame.data.UserData.addToDailyScore`). The emitted TypeScript failed to parse ("Jump target cannot cross function boundary"). UserData was then left out, and with it the document class that imports it, so the game stayed blank (round 10).
  - The emitter keeps the labels around each statement; a function starts its own list. A `break` or `continue` to another label is left untranslated, so the class is kept. papasfreezeria now translates 1320 of 1320 classes. It then hangs in a `while (true)` that FFDec built from the obfuscator's control flow (`$final_x20_catch`): not fixed here.
  - Commits: this commit
  - Tests: `test/unit/labelsIntConstants.test.ts`
  - _Requirements: 19.5_

- [x] 52. Translate: a class whose name differs from another only in case keeps its name
  - On the Mac's file system, which ignores case, FFDec writes `com/green/net/Ǻ.as` and `com/green/net/ǻ_2.as`. The Translate stage named the second class `com.green.net.ǻ_2`. Nothing imports that name, so the class was dropped, and angry-birds-online threw "ǻ is not defined" in `FB` (round 10). The script now gets the name it declares when the file name is that name plus `_<digits>` in the same package. The Emit already writes such pairs to two paths (`ǻ.class.ts`).
  - angry-birds-online then stops at "willTrigger is not defined": `EventDispatcher.willTrigger` is not in the Shim (named for the Shim owner).
  - Commits: this commit
  - Tests: `test/unit/caseCollisionName.test.ts` (new)
  - _Requirements: 17.7_

- [x] 53. Translate: cut GameMusicEmu (Alchemy) with a named stand-in
  - Owner decision 9 ("yeah cut the gamemusicemu please"). `com.gme.GameMusicEmu` imports libgme, whose Alchemy code does not parse in the bundler, so it was left out, and with it 71 classes of `com.smbc` down to `MegaManProjectile` (mario_crossover_3, round 10: BLANK on error #1065).
  - The Translator replaces the class with a generated AS3 stand-in before translation (`src/translate/classCuts.ts`, D38). The stand-in keeps the base, the `flash.*` imports and the non-private members. Static constants made of numbers keep their values; every other member gets a neutral value (`false`, `0` or `null`). Its constructor records the Named_Limit `class-cut:com.gme.GameMusicEmu`, the Translation_Report lists a `class-cut` problem, and the CLI prints a `warn [translate]` line. The rule fires only when the class imports libgme as Alchemy 2 (`sample.libgme`) or Alchemy 1 (`cmodule.libgme`) builds it.
  - mario_crossover_3: 1989 of 1989 classes translated (was 2051 of 2216, 165 left out). The Named_Limit is recorded at run time. The game is still BLANK: it now stops at "Cannot read properties of undefined (reading 'clone')" in `BmdInfo`, whose class-body statements (`BMC_VEC.push(...)` between static fields) are left untranslated. That is a separate gap.
  - super-mario-crossover: the cut applies (1130 of 1130 classes; type errors 8647 → 3043). The game is still BLANK on "cmodule is not defined": other Alchemy 1 libraries (`cmodule.awave` in standingwave3 `Sample`, `cmodule.base64Lib` in `Base64Fast`) are not cut.
  - Commits: this commit
  - Tests: `test/unit/classCuts.test.ts` (new)
  - _Requirements: 24.4_

- [x] 54. Translate: statements in a class body run in the static initialiser
  - FFDec writes code that the compiler put in the class initialiser as statements in the class body, between the static fields: in mario_crossover_3 `BmdInfo`, `BMC_VEC.push(new BmdSkinCont(...))` before `drawingBoardEnemyBmc = BMC_VEC[BMC_VEC.length - 1].clone()`. The scanner refused each one ("unsupported declaration"), so the list stayed empty and the game threw "Cannot read properties of undefined (reading 'clone')" in `BmdInfo.__clinit`.
  - The scanner now reads a class-body item with no modifiers that is not a declaration as a statement. The emitter moves its lines into `__clinit`, in source order with the static initialisers, and reads it as code of a static method. A class with such statements sets all its statics there, literal ones included, so any static read runs them. A class with no static field calls `__clinit` from a `static {}` block.
  - mario_crossover_3: 1999 of 1999 classes translated (9 with untranslated code, was 12). `BmdInfo` has no untranslated line. The game gets past BmdInfo and is still BLANK: `MapPack`'s class-body `Enum.initEnum(MapPack)` now runs, and `Enum.initEnum` names its constants through `describeType`, a named gap. `EnumConstants` then throws "Cannot read properties of null (reading 'toLowerCase')".
  - Commits: this commit
  - Tests: `test/unit/classBodyStatements.test.ts` (new)
  - _Requirements: 18.7_

- [x] 55. Translate and Emit: `describeType` lists constants
  - Owner decision 11 ("Yes, build it"). mario_crossover_3's `Enum.initEnum` names each enum constant from `describeType(cls).constant`. The loop was left untranslated, so every constant's `Name` stayed null and `EnumConstants` threw "Cannot read properties of null (reading 'toLowerCase')".
  - Design D39. The scanner no longer refuses `describeType`. The rewriter writes `describeType(v)` as `(getDefinitionByName('flash.utils.describeType'))(v)`. The Translator records each class's public constants (name, `pkg::Name` type, static flag) in source order. When a class calls `describeType`, Emit writes the function and the constant table into `src/classes.ts` and registers it under `flash.utils.describeType`. The first call records the Named_Limit `describeType-constants-only`. No Shim or Runtime change.
  - `x.@a` stored with `=` into a field or local declared String, including `local.f` through a local typed as a class of the program, is written `String(x.@a)`, as AVM2 stores its text. `Enum` does `_loc6_._name = _loc5_.@name`. Other stores are unchanged.
  - mario_crossover_3: 2020 of 2020 classes translated (9 with untranslated code). The enums get their names, and the game gets past `EnumConstants`. It is still BLANK. It now throws "Cannot read properties of null (reading 'clone')" in `BmdSkinCont.clone` from `BmdInfo.__clinit`: `BmdInfo_Enemy000` has no entry in the `embeddedBitmaps` of `src/classes.ts` (Enemy001 onwards have one), so its `bitmapData` is null. That is a separate Convert/Emit gap.
  - Two older tests used `describeType` as their example of an unsupported construct. They now use a user namespace (`x.ns::name`), which is still a gap.
  - Commits: this commit
  - Tests: `test/unit/describeTypeConstants.test.ts` (new), `test/unit/droppedDeclUses.test.ts`, `test/unit/memberTables.test.ts`
  - _Requirements: 18.8, 18.9_

- [x] 56. Convert: classes that share a bitmap character all take its image
  - mario_crossover_3 threw "Cannot read properties of null (reading 'clone')" from `BmdInfo.__clinit`: `BmdInfo_Enemy000` had no entry in the `embeddedBitmaps` of `src/classes.ts`, so its `bitmapData` was null. No off-by-one and no id clash: the SymbolClass tag links character 1032 to both `BmdInfo_Enemy011` and `BmdInfo_Enemy000`. FFDec then writes the image as `1032.png`, with no class in the name, and Convert read the class only from the file name. Every class of a shared character was left out: 101 character ids in this game.
  - `embeddedBitmapFiles` now also takes the SymbolClass pairs and links every class of the character's id to the image, besides the class in the file name. Each class is listed once.
  - mario_crossover_3: `embeddedBitmaps` goes from 475 to 755 entries, `BmdInfo_Enemy000` and `BmdInfo_Enemy011` both take `images/1032.png`, and the game gets past `BmdInfo`. It is still BLANK. It now throws "Cannot create property '1' on boolean 'true'" in `GraphicsManager.__clinit`: `new Vector.<Array>(n, true)` is translated as `new Array<any[]>(n, true)`, which makes the two-element array `[n, true]`. That is a separate Translate gap.
  - Commits: this commit
  - Tests: `test/unit/embeddedBitmapFiles.test.ts`
  - _Requirements: 9.3_

- [x] 57. Translate: `new Vector.<T>(length, fixed)` has `length` default elements
  - mario_crossover_3 threw "Cannot create property '1' on boolean 'true'" in `GraphicsManager.__clinit`. `new Vector.<Array>(Character.NUM_CHARACTERS, true)` was written `new Array<any[]>(n, true)`, which in JS is the two elements `[n, true]`. `new Vector.<T>(n)` with one argument gave `new Array(n)`: the length was right for a number, but the slots were holes, not the default of T, and a String argument became the only element.
  - The rewriter now writes `new Vector.<T>(length, fixed)` as `new Array<T>(length).fill(default)`: the length goes through `>>> 0` (a plain digit literal stays as it is), and the default is 0 for int, uint and Number, false for Boolean, null otherwise. A literal `fixed` is dropped; any other `fixed` is still evaluated, after the length. `new Vector.<T>()` stays `new Array<T>()`. Three or more arguments are a statement gap.
  - `fixed = true` is not enforced: a fixed Vector can still change its length (flash-behaviour.md says so).
  - mario_crossover_3: 2020 of 2020 classes translated (9 with untranslated code). The game gets past `GraphicsManager`. It is still BLANK. It now throws "_loc5_.sortOn is not a function" in `Games.generateGamesList`: the AS3 Shim has no `Array.sortOn` (`Level` also calls `sortOn(name, Array.NUMERIC)`). That is a separate Shim gap.
  - Commits: this commit
  - Tests: `test/unit/vectorConstructor.test.ts` (new), `test/unit/rewrite.test.ts`
  - _Requirements: 18.1_

- [x] 58. Translate and Emit: `describeType(cls)..constant`, the descendant form, gives the constants
  - Checked after a report that `describeType(CharacterInfo)..constant` came back empty in mario_crossover_3. It does not. `..constant` is written `.$descendants("constant")` and finds the `constant` children of the `<type>` that Emit builds, and `src/classes.ts` lists all 19 public constants of `CharacterInfo`. No code change.
  - The game's "cannot initiate" comes from `GameSettingsValues.initiate`, which reads `describeType(GameSettingsValues)..accessor`. Accessors are outside the approved scope (Requirement 18.8), so that list is empty and the game throws. Nothing in the game's scripts calls `CharacterInfo.initiate`. `Cheats.setUpCheats` also reads `..accessor`. It does not throw, but it registers no cheat.
  - Verified with the Shim's `Array.sortOn` applied to the converted copy only: the game now stops in `GameSettingsValues.initiate`.
  - Commits: this commit
  - Tests: `test/unit/describeTypeConstants.test.ts` (a CharacterInfo-shaped class with `..constant`)
  - _Requirements: 18.8_

- [x] 63. Translate and Emit: `describeType(cls)` lists the public static accessors
  - Owner decision 12 ("Yes, add them"). mario_crossover_3 `GameSettingsValues.initiate` threw "cannot initiate" because `describeType(GameSettingsValues)..accessor` was empty. `Cheats.setUpCheats` read the same empty list and registered no cheat.
  - Design D39. The Translator records each public static accessor after the constants: its name, `access` (`readonly`, `writeonly` or `readwrite`, from which of get and set exist), and its type (the getter's return type, else the setter's parameter type). A get/set pair is one entry. Emit writes an `<accessor name access type declaredBy/>` child for each one into the `<type>` of a class; `declaredBy` is the class's own `pkg::Name`. Instance accessors and the inherited `prototype` accessor stay out, under the Named_Limit `describeType-constants-only`, whose text now says so.
  - `x.@a` stored with `=` into a String slot is now also written `String(...)` when the receiver has index steps (`list[i].@name`). `GameSettingsValues` does `_loc4_ = _loc1_[_loc3_].@name` and then calls `_loc4_.indexOf`. Note: `var s:String = x.@a` (an initialiser, not `=`) is still not converted.
  - mario_crossover_3: 2020 of 2020 classes translated (9 with untranslated code). `GameSettingsValues` lists its 3 getters and `Cheats` its 15 get/set pairs, and the game gets past `initiateGame`. It is still BLANK. The first errors are now "Cannot read properties of null (reading 'split')" in `LevelData.getCurrentLevel` (a level's `MAP` is null, from `FakeLevel.addedListener`), "getChildAt: index 0 is out of range" in `TextFieldContainer.recolorCharacters` (from `NotConnectedMessageBox`), and a timer that keeps throwing "Error #2015: Invalid BitmapData". Those are separate gaps.
  - Commits: this commit
  - Tests: `test/unit/describeTypeConstants.test.ts`
  - _Requirements: 18.8_

- [x] 62. Translate: an E4X child stored into a String local is its text; the three mario_crossover_3 leads traced
  - `_loc2_ = _loc9_.MAP` (`_loc9_` declared XML, `_loc2_` String) was stored as an XMLList; `LevelData.getCurrentLevel` then calls `_loc2_.split("],")`. The rewriter now writes `String(...)` for `= local.child` (with `.name` and `[index]` steps) when the local is declared XML or XMLList and the slot is String, as AVM2 stores the text. A store into an untyped or Object slot is unchanged.
  - Lead "MAP is null" (the error the game shows now): `LevelData.xml` is empty. `SmbXml` is `XML(new LevelData_SmbXmlData())`, a `ByteArrayAsset` linked to `DefineBinaryData` 963, and no part of the pipeline carries embedded binary data: the ByteArray is empty. 444 classes of the game extend `ByteArrayAsset` (three level XMLs; most of the rest are music data for the cut GameMusicEmu). Convert, Emit and the Shim need a way to fill them, as `embeddedBitmaps` does for bitmaps. Not done here.
  - Leads "getChildAt(0) out of range" and "Error #2015: Invalid BitmapData": a `FontChar` builds its frames from `MovieClipInfo_FontCharMenuMc` (symbol 217), whose `skin` child (sprite 128) places bitmap character 127 directly (PlaceObject3 with `placeFlagHasImage`). Convert drops such placements ("placement dropped: DefineBits character placed directly", 45 in this game), so sprite 128 is empty, `CustomMovieClip.draw` makes no Bitmap, every font character has no child, and a message box measures 0 by 0 and asks for `new BitmapData(0, 0)`. Placing a bitmap needs a Scene_JSON symbol for it and a Bitmap built by the Player. Not done here.
  - mario_crossover_3: `LevelData` now has `_loc2_ = String(_loc9_.MAP)` and `_loc3_ = String(_loc9_.PICKUPS)`. The game is still BLANK with the same first errors, which wait for the two gaps above.
  - Commits: this commit
  - Tests: `test/unit/xmlStringStore.test.ts` (new)
  - _Requirements: 18.4_

- [x] 64. Convert and Emit: embedded binary data
  - Owner decision 13 ("Yes, build both"), Requirement 9.6, design D40. mario_crossover_3 builds its levels with `XML(new LevelData_SmbXmlData())`, a `ByteArrayAsset` linked to `DefineBinaryData` 963; nothing carried the bytes, so `LevelData.getCurrentLevel` found no level ("MAP is null", Task 62).
  - `parseStructure` reads each `DefineBinaryDataTag` (id in `tag`, bytes in `binaryData` as hex). Convert stages the bytes of each linked character as `binary/<id>.bin` in the work directory. Emit keeps an entry when its class is emitted and is not data of a cut class (`dataPackages`, new in the GameMusicEmu row of `CLASS_CUTS`), copies it to `assets/binary/<id>.bin` and lists `embeddedBinaries` in `src/classes.ts`. The template part (D40: `loadEmbeddedBinaries`, `setEmbeddedBytesLookup`, the ByteArray constructor) is not done here.
  - mario_crossover_3: 499 DefineBinaryData tags, 34.7 MB, all linked. 3 are carried (the level XMLs, 7.4 MB; `963.bin` starts `<LEVELDATA>`); 496 are music and libgme data of the cut GameMusicEmu and are not. The game cannot read them until the template part lands.
  - Commits: this commit
  - Tests: `test/unit/embeddedBinaries.test.ts` (new)
  - _Requirements: 9.6_

- [x] 65. Convert and Scene_JSON: a directly placed bitmap is a bitmap symbol
  - Owner decision 13, Requirement 9.7, design D41. mario_crossover_3 sprite 128 places bitmap character 127 directly; the placement was dropped, so the font had no glyphs ("getChildAt(0) out of range" and "Error #2015", Task 62).
  - `readUnpacked` finds the exported image of each placed `DefineBits*` character and reads its size from the PNG, GIF or JPEG header (`src/convert/imageSize.ts`). Convert keeps the placement, writes `{ type: 'bitmap', image: 'images/<id>.<ext>', width, height }`, copies the image, and writes Scene_JSON version 5. A placed character without an exported image is dropped as before. An ActionScript 1/2 conversion exports no images, so it is unchanged.
  - `template/runtime/scene.ts` (the contract only, with the coordinator's leave): `BitmapSymbol`, `formatVersion` 5, and `validateScene` checks the symbol; text and button symbols need version 4 or later. `BitmapSymbol` is not in the `SceneJson.symbols` union yet, so the Player's code is unchanged; `SceneSymbolWithBitmap` is the writer's union.
  - mario_crossover_3: 45 bitmap symbols, version 5; sprite 128 holds symbol 127 (452 by 133) at matrix `[2, 0, 0, 2, 0, 0]`. With today's Player the game does not start: the Player constructor throws "Cannot read properties of undefined (reading 'map')" in `withoutUnrenderableEntries`. So this goes to `main` with the Player part of D41.
  - Commits: this commit
  - Tests: `test/unit/placedBitmaps.test.ts` (new), `test/unit/buttons.test.ts`
  - _Requirements: 9.7_

- [x] 66. Runtime and Shim: a class linked to embedded binary data holds its bytes
  - The template part of design D40 (Requirement 9.6, owner decision 13). `template/runtime/embeddedBinaries.ts` `loadEmbeddedBinaries(list, assetBase = 'assets/')` fetches each listed file as an ArrayBuffer and installs the lookup with `setEmbeddedBytesLookup` (`template/shim/ByteArray.ts`); a file that fails records Named_Limit `embedded-binary-not-loaded:<path>` and the others still load. The lookup walks from the class up its prototype chain to the nearest listed class. `template/src/main.ts` calls it after `loadEmbeddedBitmaps`, before the Player is built, when `classes.embeddedBinaries` has entries.
  - The ByteArray constructor, for a subclass the lookup knows, copies the bytes in (each instance its own copy), with `length` their count and `position` 0. A plain `ByteArray` and an unlisted subclass start empty as before.
  - Not checked against Flash: `position` 0 and the copy per instance are from design D40.
  - Commits: this commit
  - Tests: `test/unit/embeddedBinariesRuntime.test.ts` (new; `fetch` is a stand-in in the test)
  - _Requirements: 9.6_

- [x] 67. Runtime: a placed bitmap symbol is a Bitmap child
  - The Player part of design D41 (Requirement 9.7, owner decision 13). `BitmapSymbol` is in the `SceneJson.symbols` union. `withoutUnrenderableEntries` passes a bitmap symbol through (it threw "reading 'map'" before), and `canRender` accepts an entry whose symbol is a bitmap.
  - `template/runtime/placedBitmaps.ts` `loadPlacedBitmaps(scene)` decodes the image of every bitmap symbol before the Player starts and gives the pixels by symbol id (`PlayerOptions.bitmapPixels`); `main.ts` and the timeline-only page both call it. The decoder is `decodeImagePixels`, taken out of `embeddedBitmaps.ts` so both loaders use one. An image that fails is Named_Limit `placed-bitmap-not-loaded:<image>` and the placement is a transparent Bitmap of the symbol's size.
  - `createChild` builds `new Bitmap(bitmapData)` with a new BitmapData of `width` by `height` per instance, registers a container node (the Stage tree pushes the pixels as for any Bitmap) and gives an unnamed placement the next Default_Instance_Name. A button state builds one the same way.
  - Not checked against Flash, as D41 says: whether two placements share one BitmapData, and smoothing (it is off here, the Bitmap default).
  - Converted games: mario_crossover_3 has 45 bitmap symbols and no dropped placement left; it gets past the level map and the #2015 loop and stops next at `STAT_VEC[i][obj]`, a Dictionary read through a Vector element that Translate does not rewrite (not a Runtime fault). papasfreezeria has 110 bitmap symbols, starts with no console error and then stops responding in a translated obfuscated loop (`while (true)` with `goto` comments); the same build from main 9311f74 stops in the same loop, so it is not from this task. The full suite and the end-to-end tests were not run.
  - Commits: this commit
  - Tests: `test/unit/placedBitmapRuntime.test.ts` (new; FakeBackend, so no picture is checked)
  - _Requirements: 9.7_

- [x] 69. Translate: a Dictionary reached through an index or member chain
  - mario_crossover_3 `CustomMovieClip` declares `STAT_VEC:Vector.<Dictionary>` and writes `this.STAT_VEC[f][obj] = [...]` and `this.STAT_VEC[f][obj]`. Only a name typed Dictionary was rewritten, so these stayed index syntax on a Map: the store was lost and the read gave undefined.
  - The receiver of the Dictionary rewrite (`src/translate/rewrite.ts`, `receiver`) now follows `[index]` steps on a type `Vector.<T>` and `.field` steps on a class of the program, from a local, a parameter, a field or `this.field`. When the chain ends at Dictionary (or a class that extends it), `R[k]`, `R[k] = v`, `R[k] op= v`, `++R[k]`, `delete R[k]`, `k in R` and `for each`/`for` over `R` get the Map calls. A chain through an untyped or Array step is left as it was.
  - Commits: this commit
  - Tests: `test/unit/dictionaryChain.test.ts` (new), and the Dictionary rewrite tests
  - _Requirements: 18.2_

### Block E: Runtime and Convert, drawing and input

- [x] 27. Runtime and Convert: shapes
  - An outline without geometry no longer blanks the stage; holes cut from their own fill only; curve detail follows the scale on the stage (`setShapeDetail`); contour nesting follows the curves; a sub-pixel stroke of an enlarged shape keeps its width; a shape file with its linkage name is read; a colour offset on a removed clip's node does nothing.
  - Commits: `0799dff`, `ab9edef`, `25491f6`, `49c4537`, `759f9bf`, `e6e9db3`, `2d064ff`
  - Tests: `test/unit/pixiBackend.test.ts`, `test/unit/curveDetail.test.ts`, `test/unit/evenOddCurves.test.ts`, `test/unit/convertModel.test.ts`, `test/unit/svgToShape.test.ts`, `test/unit/readUnpacked.test.ts`
  - _Requirements: 20.1, 20.2_

- [x] 28. Convert and Runtime: dynamic and input text fields, typing and focus
  - Dynamic and input `DefineEditText` fields are placed and drawn; a press over an input field gives it the typing (`template/runtime/textInput.ts`); `stage.focus` does the same; `maxChars` and `restrict` apply. The AVM1 part of `499b3de` (pick of a text field under a plain clip) is named in the AVM1 spec.
  - Commits: `c73b04c`, `499b3de`, `8bc9eb7`
  - Tests: `test/unit/convertEditText.test.ts`, `test/unit/convertStaticEditText.test.ts`, `test/unit/parseStructureIds.test.ts`, `test/unit/textField.test.ts`, `test/unit/avm1Runtime.textField.test.ts`, `test/unit/scriptFocusTyping.test.ts`
  - _Requirements: 20.3, 21.4_

- [x] 29. Runtime: a clip the timeline creates later runs its frame-1 script
  - Commits: `ea99352`
  - Tests: `test/unit/lateClipFrameScript.test.ts`
  - _Requirements: 20.7_

- [x] 30. Convert and Runtime: blend modes
  - A placement's blend mode is written to Scene_JSON as `blendMode`; `multiply`, `screen` and `add` are drawn; other modes are normal with a Named_Limit. Not checked in `e06885d`: any picture from the Pixi backend, the full suite, the game that needs it.
  - Commits: `8eb5b30`, `e06885d`
  - Tests: `test/unit/blendModePlacement.test.ts`, `test/unit/blendModeRuntime.test.ts`
  - _Requirements: 20.4_

- [x] 31. Shim and Runtime: `DisplayObject.mask` clips the masked object
  - The `mask_reapply` sample now converts with no gap; its `overallMatch` stays 99.99. Not run in the commit: the full suite, any real game.
  - Commits: `def73a9`
  - Tests: `test/unit/displayObjectMask.test.ts`, `test/unit/emitMainCollision.test.ts`, `test/web/outcomes.e2e.test.ts`; `test/fixtures/mask_reapply/FINDINGS.md` updated
  - _Requirements: 20.5_

- [x] 32. Runtime and Shim: hit testing and dragging
  - A timeline shape is hit where it has paint; `Sprite.hitArea`; `Sprite.startDrag` and `stopDrag`.
  - Commits: `f76a802`, `0203bc6`, `f302eeb`
  - Tests: `test/unit/shapeOutlineHit.test.ts`, `test/unit/spriteHitArea.test.ts`, `test/unit/spriteDrag.test.ts`
  - _Requirements: 21.1, 21.2, 21.3_

- [x] 33. Runtime: draw and measure with the stored scale
  - Commits: `1841fb3`
  - Tests: `test/unit/storedScale.test.ts`
  - _Requirements: 20.6_

### Block F: web and hosting

- [x] 34. Web, Runtime and Docs: sample yard, preview images, Ruffle frame, README pictures
  - The two whole games come first in the sample yard; bitmap images are requested with CORS so the sandboxed preview draws them; Ruffle shows the whole stage (`showAll`); the README gets screenshots and an up-to-date support list. `034bce5` and `2cf0072` add no test file (`034bce5` was checked in headless Chromium).
  - Commits: `e2235b4`, `4d9fc2e`, `034bce5`, `2cf0072`
  - Tests: `test/web/labels.test.ts`, `test/unit/pixiLoadImage.test.ts`
  - _Requirements: 22.5_

- [x] 35. Web: job page and result texts
  - The page asks for the job when the event stream is silent for 4 s; a refusal the Facts decide is settled without a queue or a process (`factsRefusal` in `src/pipeline/cli.ts`); an unmeasured result says "not run". `f17f53c` was prompted by ActionScript 1/2 runs before Verify ran for them; the rule is general (possible overlap with the AVM1 spec).
  - Commits: `6613fcb`, `0d4b84e`, `f17f53c`
  - Tests: `test/web/resultStates.chromium.test.ts`, `test/unit/cliFactsRefusal.test.ts`, `test/web/factsRefusal.test.ts`, `test/web/measuredText.test.ts`
  - _Requirements: 22.2, 22.3, 22.4_

- [x] 36. Samples and Build: fetched example games
  - Five freeware web games, fetched from the Internet Archive at image build by `npm run fetch:games` (`scripts/fetch-games.ts`, `src/samples/fetchedSample.ts`), pinned by SHA-256, never committed, with `samples/LICENSES/FREEWARE-NOTICE.txt`; `mofle` (MIT, ActionScript 1/2) the same way, its SWF not committed because of embedded font outlines. The prewarm gives large games more time and a fetched game only warns; `SWF_RESURRECT_FFDEC_HEAP` is set for the prewarm only.
  - Commits: `b255f44`, `66f1c1b`, `1d4c0ed`, `6191118`
  - Tests: `test/unit/fetchGames.test.ts`, `test/web/prewarm.test.ts`, `test/unit/spawnFfdecOptions.test.ts`; support `test/support/provenance.ts`
  - _Requirements: 22.1, 5.4_

- [x] 37. Unpack, Pipeline and Test: FFDec stack, process trees and POSIX paths
  - Every FFDec run gets `-Xss64m`; the kill-tree test's fake java skips the JVM options; a timed-out child is killed with its descendants on POSIX; a file URL importer resolves on POSIX (`vitest.config.ts`). `5865c87` changes no test file; the failing case it fixes is in `test/unit/shimResolve.test.ts`.
  - Commits: `ed1cfce`, `c300df5`, `0e555c4`, `5865c87`
  - Tests: `test/unit/spawnFfdecOptions.test.ts`, `test/e2e/killTree.e2e.test.ts`, `test/unit/processTree.test.ts`, `test/unit/shimResolve.test.ts`
  - _Requirements: 5.3, 22.6_

- [x] 70. Web: the left-out list groups entries that say the same thing
  - Seen while recording the demo: a converted ActionScript 1/2 game listed 132 entries, 64 of them the same `avm1-limit` sentence, once per script. The other entries were buried and the tile's "132" read as 132 different things.
  - `web/client/src/graveGroups.ts` `groupUnsupported`: entries with the same kind and the same message are one row, in order of first appearance. A message that begins with its place (a script file ending in `.as`, or `text field N`) gives that part to the places, so the rest can match. The row shows the count and opens (`details`) to every place. Every entry is in exactly one group; a test adds the counts up.
  - The tile now shows the count of rows. When rows were merged its line reads "different limits in the list of what was left out, found in N places", so the count of entries is still on the page. With nothing merged the old wording stays.
  - The server and `unsupported-features.json` are unchanged; this is the page only.
  - Commits: this commit
  - Tests: `test/web/graveGroups.test.ts` (new), `test/web/outcomeText.test.ts`, `test/web/resultStates.chromium.test.ts` (one case added, in Chromium)
  - _Requirements: 22.7_

- [x] 71. Web: the converted preview fills its pane
  - Seen while recording the demo: a game with a 360 by 420 stage sat small in the middle of the converted pane while the Ruffle pane was filled. The emitted page draws its canvas at the stage's size and only ever shrinks it (`max-width: 100%`).
  - `web/client/src/players.ts`: when the stage size is known, the preview frame gets the stage's own size and is scaled as a whole (`transform: scale`) to the pane inside its bezel, centred; a ResizeObserver keeps it fitted. `fitStage` and `stageSize` in `outcomeText.ts` hold the arithmetic: the largest scale that keeps the whole stage inside, so the aspect is kept and nothing is cut. The frame is sandboxed, so its page cannot be styled from the result page; the emitted project and Verify are not touched.
  - Without a stage size (no result and no header facts) the frame is laid out as before.
  - Not changed: "Open the converted game in a new tab" still shows the project's own page at its own size. A scaled-up frame is the same pixels enlarged, so it is softer than Ruffle's redraw at the larger size.
  - Commits: this commit
  - Tests: `test/web/outcomeText.test.ts` (`fitStage`, `stageSize`), `test/web/resultStates.chromium.test.ts` (the frame covers the pane as the Ruffle frame does, in Chromium)
  - _Requirements: 22.8_

- [x] 74. Translate: a String parameter given an XML value holds its text
  - mario_crossover_3 `LevelData` calls `LevelID.getWorldNumber(_loc2_.@ID)`, and `getWorldNumber(param1:String)` calls `param1.indexOf`. AVM2 converts an argument to the declared type of its parameter, so `param1` is the attribute's text. The translated method got the XMLList, and round 11 stopped on "t.indexOf is not a function". The gap was not the `var s:String = x.@a` initialiser named in Task 63.
  - Every method, accessor, constructor and package-level function now starts, for each parameter declared `String`, with `if (isXMLValue(p)) p = String(p);`, beside the existing int and uint coercion. A value that is not XML passes as it is. `isXMLValue` is imported from the Shim when it is used.
  - Only a program that can make an XML value gets the check: some class names `XML`, `XMLList` or `describeType`, or uses an XML literal, `@` or `..` (`programUsesXml`, computed once in `planTranslate`). Other programs, and their imports, are unchanged. Inside such a program every String parameter is checked, because callers are not traced; the check is two `instanceof` tests.
  - mario_crossover_3: the indexOf error is gone. The next stops are `arr.sort(Array.NUMERIC)` (sort options are not handled) and setting `width` on a class that overrides only `get width` (the inherited setter is hidden).
  - Commits: this commit
  - Tests: `test/unit/stringParamXml.test.ts` (new); `test/support/evalTranslated.ts` gives a stand-in Shim the Shim's `isXMLValue`
  - _Requirements: 18.4_

- [x] 75. Translate: a loop that holds a `§§goto` is a statement gap
  - papasfreezeria froze the tab in the first `enterFrame` of its document class, in `flipline.api.§_-4q§.§final catch§`. FFDec wrote the method as `loop0: while (true) { while (true) { ... §§goto(addr00e4); } ...; §§goto(addr00cf); }` with labels `addr00cf:` and `addr00e4:`, and guard registers `_loc10_`/`_loc11_` that are never written. Each `§§goto` was a statement gap (Requirement 19.2), so the jump that leaves the outer loop was lost and the loop never ended.
  - FFDec cannot structure this method: with `-deobfuscate max` and `traps` FFDec 26.4.0 throws (`IndexOutOfBoundsException` in `DeobfuscatePopIns`); with `deadcode` it writes the file with about 4400 `ConvertException`s and the method keeps both `§§goto`s. The obfuscation verdict for papasfreezeria is "not detected" (461 of 10696 names invalid), so Recovery does not run.
  - A `while`, `do`, `for` or `for in`/`for each` statement with a `§§goto` anywhere inside it is now itself the statement gap: the whole loop is left as `// AS3:` comments with one `unsupported-construct` Diagnostic (`LOOP_GOTO_REASON`). Statements before and after the loop, and loops without a jump, are translated as before. A `§§goto` outside any loop stays a statement gap of its own.
  - Commits: this commit
  - Tests: `test/unit/loopGotoGap.test.ts` (new; it runs the translated method, which returns, and fails without the change)
  - _Requirements: 19.2_

- [x] 77. Translate: a field's type is resolved in the file that declares it, for the Dictionary receiver chain
  - mario_crossover_3 `MarioBase` constructor: `for each(_loc1_ in this.level.ALL_ANIM_TMRS_DCT)`. `level:Level` is declared in `LevObj`, and `ALL_ANIM_TMRS_DCT:CustomDictionary` (a Dictionary subclass) in `Level`. `MarioBase` does not import `com.smbc.level.Level`, so the Task 69 chain looked the type name up against `MarioBase`'s imports, found no class and stopped; the loop became `for of` over the Map itself and threw "object is not iterable".
  - The member tables now record, for each instance field type and getter return type, the translated class it names as resolved against the declaring file's package and imports (`instanceTypeClasses`, `instanceValueClass`), and each getter's declared return type (`getterTypes`, `instanceValueType`). The Dictionary receiver (`src/translate/rewrite.ts`, `receiver`) uses these for `this.f`, a bare field and each `.f` step, and falls back to the current file's names when nothing is recorded. So `this.f.g`, `f.g` and `this.getter.g` ending at Dictionary or a subclass get the Map calls: `for each` walks the values, `for in` the keys, and `R[k]` reads use `get`. A chain through an untyped step is left as it was.
  - Commits: this commit
  - Tests: `test/unit/dictionaryChainForEach.test.ts` (new): values and keys through an inherited field whose type the subclass does not import, a bare field, a getter, an untyped field left unchanged, and the loops run against a Map
  - _Requirements: 18.2_

- [x] 76. Translate: collection fields are created on first use, before `super()`
  - Owner decision 14 ("Yes, approve it"), breadth design D42 as amended. mario_crossover_3 `LevObj` declares `private var statusEffectsDct:Dictionary = new Dictionary();`; the `CustomMovieClip` constructor calls `gotoAndStop`, which reaches `LevObj.getStatusEffect` while the field is still undefined (a TypeScript field initialiser runs after `super()` returns), so r12spot stopped on "Cannot read properties of undefined (reading 'get')".
  - An instance field of a class that extends another, whose initialiser is a fresh collection, is now `declare`, and the class's `static` block defines a prototype accessor: the getter evaluates the initialiser, defines the result as the instance's own writable, enumerable property and returns it; the setter defines the written value the same way. Covered: an array or object literal of constants; `new Array(...)`, `new Object()`, `new Dictionary(...)`, `new Vector.<T>(...)` with constant arguments; `new X(...)` with constant arguments where `X` is a translated Dictionary subclass that constructs plainly (`plainConstruction` in the member tables: no constructor, or one whose only statement is `super(...)` with its parameters or literals, and only literal instance field initialisers, on every class up to Dictionary). Every other computed initialiser stays a TypeScript field initialiser. D38 child fields and D14 hoisted fields keep their forms.
  - Limit (named in D42): an untouched field is not an own property, so `Object.keys`, `for in` and `JSON.stringify` do not list it until first use.
  - Commits: this commit
  - Tests: `test/unit/collectionFieldsFirstUse.test.ts` (new): a base constructor that calls an override reads the field before `super()` returns; each instance gets its own value; a first write is kept; an untouched field is not in `for in` or JSON, and is once read; other computed initialisers (`new Busy()` with a constructor body, `new Date()`) are unchanged
  - _Requirements: 24 (breadth)_

- [x] 73. Translate: an override of one half of an accessor keeps the inherited other half
  - mario_crossover_3 `CustomMovieClip` declares `override public function get width()` and `get height()` with no setters. AS3 keeps the inherited setters; a JavaScript accessor with only a getter hides the parent's setter, so `new MessageBoxBackground(...).width = this.bg.width` (`NotConnectedMessageBox.createGraphics`) threw "Cannot set property width of [object Object] which has only a getter".
  - For an `override` instance getter with no setter in its class, the translator writes `override set name(value: any) { super.name = value; }` after it; for an `override` setter with no getter, `override get name(): any { return super.name; }`. An accessor without `override` gets nothing. No half is written when the translated ancestors are known not to have it: the member tables now record which halves each instance accessor declares (`accessorHalves`, `inheritedAccessorHalf`), so a getter overriding a read-only accessor gets no setter. Through a Shim parent the halves are not recorded, so the half is written; if the Shim property has no such half, the delegation fails as the access did before.
  - Commits: 242a515, this commit
  - Tests: `test/unit/accessorHalf.test.ts` (new)
  - _Requirements: 18.4_

### Block G: the test rounds (harness in `../swf-test-games`, no commits here)

- [x] 38. Harness: batches, conversion, build and Verdicts
  - `harness/batches.json` (10 Batches); `harness/run-batch.sh` converts with `--verify`, builds with Vite and runs the Play_Check; `harness/run-par.sh` and `harness/run-par2.sh` convert P at a time and play-check one at a time; `harness/recheck.sh` runs a new Play_Check on already-built projects; rows go to `harness/results/<round>.tsv`, screenshots to `runs/<round>/`. Verdicts as in Requirement 23.3.
  - Commits: none in this repository.
  - Tests: none; the harness is the test.
  - _Requirements: 23.1, 23.2, 23.3, 23.6_

- [x] 39. Rounds r0 to r5 with Play_Check v1
  - Baseline on `2eb1b3b`, then r1 `d423271`, r2 `7f4066e`, r3 `57d9e1b`, r4 `0799dff`, r5 `492d71d` (results in the design, "Round results"). Harness noise was found in r2; from then on Rounds ran alone. r5: 66/100 against a v1 Baseline of 44 or 45.
  - Commits: none in this repository (the round commits are fixes listed in other tasks and in the AVM1 spec).
  - _Requirements: 23.2, 23.5_

- [x] 40. Play_Check v2 and v3, Baseline re-measured, Rounds r6 to r9
  - v2 (`playcheck2.mjs`) and v3 (`playcheck3.mjs`); Baseline re-measured with v3 on the same builds: 55/100. r6 `5246b92` (a Debug_Session commit, not on `main`) 70/100 on v2; r7 `aa587c3` 77/100; r8 `726bf6f` 80/100; r9 `879f2c8` 79/100. Counted from the results files after the removal of Task 44: Baseline 53, r7 75, r8 78, r9 77 of 98.
  - Commits: none in this repository.
  - _Requirements: 23.4, 23.5_

- [x] 41. Debug_Sessions merged into `main`
  - `debug-as2` and `debug-as3` fixed failures on their own branches; the merges bring text fields and the stroke fix, typing into input fields, MochiCrypt, FFDec name escapes and guard registers, Vector literals, deobfuscation and import scope. The merge bodies name "2 known click_block failures" in their suite runs.
  - Commits: `57d2ebf`, `976a9ce`, `ee3bb5e`, `2d9dc37`, `0d67c9b`
  - _Requirements: 23.2_

- [x] 42. Fresh 5: games never tested before
  - Five new games on `726bf6f`: 3/5 `ALIVE`. Re-run on `b699230`: 5/5. On `879f2c8`: 5/5.
  - Commits: none in this repository.
  - _Requirements: 23.1, 23.2_

- [x] 43. Play_Check v4 written
  - `harness/playcheck4.mjs` clicks visible button-sized Pixi containers first, then the v3 grid with an extra top row and left column, for start buttons the v3 grid missed (`harness/TODO-v4.md`). A full Round with it is Task 46.
  - Commits: none in this repository.
  - _Requirements: 23.4_

- [x] 44. Two adult games removed from the Game_Test_Set
  - At the user's request on 2026-12-03, from all lists and results. Batch 6 has 8 games; totals are out of 98 from now on.
  - Commits: none in this repository.
  - _Requirements: 23.1_

### Block H: open items

- [x] 45. E4X, first-version scope, on `main`
  - Owner decision 5. Translate D11: types, `XML(v)`/`XMLList(v)`, `.@a` read/write/delete, `..a`/`..*`/`..@a`, `.*`, `$child` for a child named like an XML method on a typed receiver, filters `x.(pred)`, literals through `xmlLiteral`, and `x.public::name` (also `internal`, `protected`, `private`). The Shim's `XML`/`XMLList` (`template/shim/XML.ts`) are Proxies with their own parser.
  - Named gaps that stay per-statement errors: user namespaces on XML and other `ns::name` (`default xml namespace`, `motion_internal::`), `describeType`, `xml += <b/>`, compound assignment or `++` on an attribute, stores into a `..`, `.*` or filter result. A child named like an XML method on an untyped receiver gives the method.
  - Commits (the local E4X branch, picked onto `main`): `a7f58ea`, `75161de`, `c3ceabf`, `e8dfc6c`, `38e8602`, `d51c2fa`, `69e8817`, `84036bd`, `807d2d3`, `20315be`, this commit
  - Tests: `test/unit/e4xTypes.test.ts`, `test/unit/e4xAttributes.test.ts`, `test/unit/e4xDescendants.test.ts`, `test/unit/e4xFilter.test.ts`, `test/unit/e4xLiteral.test.ts`, `test/unit/e4xNamespace.test.ts`, `test/unit/vectorValueE4x.test.ts`, `test/unit/memberTables.test.ts`, `test/unit/flashApiTable.test.ts` and the Shim's XML tests (`84036bd`, `807d2d3`)
  - Re-check with Play_Check v4 on 2026-12-03, before (latest round row) and after. E4X statements left untranslated in the nine games fell from 227 to 28, all named gaps:
    - happy-wheels: ALIVE, but input changed nothing → ALIVE with input (idle 56, input 36), 0 errors.
    - dumb-ways-to-die: STUCK → ALIVE (input 10), 0 errors. 7 `motion_internal::` stay.
    - jacksmith-14015: BLANK → ALIVE (idle 7, input 38), 0 errors. 1 `describeType` stays.
    - bloonstd4: ALIVE → ALIVE. The errors are not E4X: `hitTestObject` on an untyped value, and `for each` over a null Array.
    - sports_heads_football_championship: ALIVE → ALIVE. Its errors are not E4X.
    - ruff-bb-smoothie-6: STUCK → STUCK on `Video` (owner decision 7). 8 `default xml namespace` stay.
    - bloons-tower-defense-5: BLANK → BLANK on a Child_SWF. 12 `describeType` stay.
    - angry-birds-online and papasfreezeria: BLANK → BLANK with 0 runtime errors. The cause is not found.
  - Full suite on the combined branch (`main` `bc2bff6` and E4X): 3430 pass, 4 fail. Two are the known click_block pair. The other two were old tests that expected E4X to be refused. They are fixed in this commit: the translate property generator's unsupported E4X form is now `x.ns::name` (a user namespace, still a named gap), and the HTMLDOM literal test expects `xmlLiteral`. Tests: `test/property/gen/genAs3.ts`, `test/property/translateLineAccounting.test.ts`, `test/unit/xmlLiteralToken.test.ts`.
  - _Requirements: 25.1, 18.4_

- [ ] 46. Re-measure r9 and the Baseline with Play_Check v4
  - `results/r9-v4.tsv` has 18 of 98 rows. Commands are in the `PROGRESS.md` resume notes (`PLAYCHECK=playcheck4.mjs harness/recheck.sh r9 r9-v4`, then the same for `r0-baseline`).
  - _Requirements: 25.2_

- [ ] 47. Round 10 with Play_Check v4 on current `main`, then deploy the live host
  - Includes re-measuring the two r9 regressions whose fixes came after r9 (`0203bc6`; `35eda9c` and `752792e` in the AVM1 spec).
  - _Requirements: 25.3_

- [ ] 48. Owner decision and checks that are not done
  - Owner decision 9 (cut GameMusicEmu) is taken: the work is Task 53. Owner decision 10 (networking out of scope) makes ssf2 a named limit (O8).
  - Not verified, as the commit bodies say: pixels of `BitmapData.draw` in a browser (`2b6ea58`); the Pixi picture of blend modes (`e06885d`); a real game loading side files (`727427a`, `9e4c2d7`); a real zip upload in a browser (`685c701`); the full suite after the Shim and Runtime commits of 2026-12-03 whose bodies say it was not run.
  - _Requirements: 25.4, 25.5_
