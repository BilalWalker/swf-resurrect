# Design Document

## Overview

This design records how SWF_Resurrect was made to run real Flash web games, and why each rule is as it is. It was written on 2026-12-03, after the work, from the commit messages on `main` (up to `752792e`) and from `../swf-test-games/PROGRESS.md`. It describes code that exists. Terms are those of `requirements.md`.

The method was a loop, not a plan:

1. Convert a Batch of real games with the current `main`, build each project, run the Play_Check, and write one Verdict per game.
2. For each game that is not `ALIVE`, read the first error of the page or of the conversion.
3. Fix the cause with a general rule, with tests that use synthetic inputs or Fixture_Classes. No rule is keyed on a game.
4. Run the next Round and compare totals with the Baseline.

From round r6 on, up to three sessions fixed failures in parallel: the main session on `main`, and two Debug_Sessions (`debug-as2`, `debug-as3`) on their own branches, merged into `main` by merge commits (`57d2ebf`, `976a9ce`, `ee3bb5e`, `2d9dc37`, `0d67c9b`). The ActionScript 1/2 fixes of that loop are in `.kiro/specs/avm1/`.

Evidence comes from three sources: the commit bodies (each names how it was verified and what was not), the test files named below, and the Round results in `../swf-test-games/harness/results/`. Where a commit body says a behaviour was taken from the AS3 documentation and not measured, this design says so too.

### Result at a glance

| Measure | Value | Source |
|---|---|---|
| Baseline, Play_Check v3, 100 games | 55/100 `ALIVE` | `PROGRESS.md`, `results/r0-v3.tsv` |
| Round r7 (`aa587c3`), v3 | 77/100 | `PROGRESS.md` |
| Round r8 (`726bf6f`), v3 | 80/100 (1.45x Baseline) | `PROGRESS.md` |
| Round r9 (`879f2c8`), v3 | 79/100 | `PROGRESS.md` |
| Same rounds, after the 2 adult games were removed (98 games) | Baseline 53, r7 75, r8 78, r9 77 | rows of `results/*.tsv`, counted on 2026-12-03 |
| Fresh 5 (games never tested before), `b699230` and `879f2c8` | 5/5 `ALIVE` | `PROGRESS.md` |

The `/100` figures are as `PROGRESS.md` records them. The results files were edited on 2026-12-03 to drop the two removed games, and both were `ALIVE` in each of these Rounds, so the `/98` totals are 2 lower. Future Rounds count out of 98.

## Architecture

```
upload or CLI input
  |
  v
Facts (src/facts/)                     Block A
  readFacts: FWS, CWS, ZWS (LZMA, src/facts/lzma.ts)
  unwrap: plain inner SWF | MochiCrypt (mochiCrypt.ts) | LZMA-alone
          <= 3 levels, inner SWF <= 64 MiB (MAX_DECODED_BYTES)
  |
  v
Unpack (FFDec, -Xss64m, optional -Xmx)  Block A
  AS3: autoDeobfuscate=1, images exported
  |
  v
Convert (src/convert/)                  Block E
  shapes, edit text, blend mode per placement, ffdecNames
  |
  v
Translate (src/translate/)              Block D
  casts, statements, load order, names, collections, obfuscator forms
  |
  v
Emit + gate, then side files copied     Block B
  public/files/ <- --side-files or zip entries; child SWFs named
  |
  v
Emitted_Project
  template/shim/     Blocks B, C (loading, value classes, stubs, members)
  template/runtime/  Block E (drawing, hit testing, typing, blend, mask)

../swf-test-games/harness (outside the repo)   Block G
  run-batch.sh / run-par.sh / run-par2.sh -> convert + vite build
  playcheck{,2,3,4}.mjs -> Verdict -> results/<round>.tsv
  recheck.sh -> new Play_Check on already-built projects
```

The web app (`web/`) shows the same Outcome_File. Block F changed how it takes zips, settles refusals, polls a silent job and labels unmeasured results.

## Decisions

### Block A: wrappers and packed files

| # | Decision | Reason | Source |
|---|---|---|---|
| D1 | The Inner_SWF is converted when there is exactly one embedded SWF at the top level, it is at least half of the Wrapper's uncompressed length, and it passes the Facts_Reader with the upload limits. Applied again inside, at most 3 levels. | With two or more embedded SWFs the tool does not guess. The half rule keeps a file that has its own timeline and carries a small SWF as an asset from being unwrapped. The half and the 3 are chosen, not measured. | `26582fa`, `docs/outcome.md` "Wrapper files" |
| D2 | The Inner_SWF is written to the work directory. The input file is never changed, and the web app's original player still plays the uploaded file. | The comparison with the original must show what the user gave. | `26582fa`, `4ae9758` |
| D3 | MochiCrypt and LZMA-alone payloads are decoded in the Facts stage, as the preloader would decode them at run time. | The unwrap rule knew only a `DefineBinaryData` that is a SWF as it stands, so the preloader was converted and the movie was not (two files of the test set drew a black stage at 100 % match). The project converts one SWF; the preloader's own decode at run time has nothing to load. | `10a6756`, `f839654` |
| D4 | The LZMA decoder is written in the repository. | Node's zlib has no LZMA, and the project rule is no new dependency. | `d95c090` |
| D5 | The upload limit (20 MiB) is for the uploaded file. Each SWF taken out has its own 64 MiB limit. Above it the run is refused `too-large` with its own sentence. | A 7.6 MB loader held a 42.7 MB movie. A silent fall-back to the loader would hide the reason. The 64 MiB is chosen, not measured. | `851973f` |
| D6 | FFDec exports ActionScript 3 with `autoDeobfuscate=1`. | One local file had 7618 `§§push`, 7697 `§§pop` and 2860 `§§goto` without it. For ActionScript 1/2 the option is not neutral on clean code; that case is handled in `.kiro/specs/avm1/`. | `e4823cf`, `b23d4d8` |
| D7 | Every FFDec run gets `-Xss64m`. `-Xmx` is added only when `SWF_RESURRECT_FFDEC_HEAP` holds a valid size, and the image sets it for prewarm only. | A deep function made FFDec overflow its stack on some runs, so a file was refused as damaged in some Rounds and not others. On the 4 GB host a 9.8 MB file's dump ran out of the default heap. | `ed1cfce`, `6191118` |

### Block B: side files and loading

| # | Decision | Reason | Source |
|---|---|---|---|
| D8 | Side files are checked before any stage and copied after Emit to `public/files/`. The rules live in the pure `src/sidefiles/sidePaths.ts`, shared by the CLI and the zip reader `web/server/unzip.ts`. | One rule set for both entries. The limits are chosen, not measured. | `727427a`, `685c701` |
| D9 | A Child_SWF is not converted and not copied. It is a `child-swf` gap. | Converting several SWFs into one project is out of scope. | `727427a`, `e043ae1` |
| D10 | The loading classes read only `files/` of the project (`template/runtime/localUrl.ts`). No network, no credentials, a redirect is an error. `Loader.loadBytes` takes images; SWF bytes give `ioError` #2124. | The project must not reach outside itself. | `9e4c2d7`, `1bc7932` |
| D11 | A refused URL gives `ioError` when nobody listens for `securityError`. | A game that listens for `complete` and `ioError` only, retries on `ioError` and then starts, waited for ever on `securityError` alone. | `32de787` |
| D12 | The movie's `loaderInfo` sends `progress` (all bytes), `init` and `complete` once after the first frame step. `url` is `file:///movie.swf`. | Preloaders wait for those events. A Sitelock that splits the URL threw on the empty string. The name `movie.swf` is ours; the original file name is not kept. No other host is given (owner decision 6). | `53df637`, `a6e585a`, `f59fa0d` |

### Block C: Shim breadth

| # | Decision | Reason | Source |
|---|---|---|---|
| D13 | `Matrix`, `ColorTransform`, `Matrix3D`, `Vector3D`, `ByteArray`, `BitmapData`, `Bitmap` and `ApplicationDomain` move from `gap` to `real`. | They were gaps because a neutral stub value would be silently wrong. Real results remove that reason. `ByteArray` and `BitmapData` were moved by the owner. | `6163c11`, `72c352d`, `44b2b48`, `b12a9b8`, `ed08811` |
| D14 | `BitmapData` keeps RGBA bytes, not premultiplied. `draw()` of a display object goes to a rasterizer that the Player installs; the Pixi backend renders the node into a render texture and unpremultiplies. | PixiJS returns premultiplied pixels. The pixels a real `draw()` gives in a browser were not verified. | `b12a9b8`, `2b6ea58` |
| D15 | `beginBitmapFill` fills with the alpha-weighted average colour of up to 16 by 16 pixels; under half alpha, no fill. Named_Limit `bitmap-fill-solid`. | A missing method stopped a screen from being built. A mostly transparent bitmap must not become a solid block. | `b699230` |
| D16 | `flash.utils.Proxy` is exported as `flash_utils_Proxy`. | Owner decision 2; `.kiro/specs/as3-coverage/design.md` D21 holds the full rule. | `65ec648`, `b93895a`, `5dce959` |
| D17 | `Capabilities` answers `version` "WIN 32,0,0,0", `playerType` "PlugIn", `os` "Windows 10". `language` and screen size come from the browser. | Chosen by us: the answer most games were written for. | `d9a7361` |
| D18 | `Microphone` is a muted stub, as when the user denies access. | Owner decision 4. The page has no microphone. Defaults are the AS3 documentation values, not measured. | `2dff278` |
| D19 | Filter classes, `StyleSheet`, `Font`, `TextFormat` beyond font, size, colour and align, and `Stage.quality` keep their values and are not drawn. Each records a Named_Limit. | A game that only builds them must not stop. Drawing them is not in scope. | `4b52cbb`, `726bf6f`, `aa587c3`, `92b44c7`, `ba489fc` |
| D20 | The 38 instance fields of the display classes are `#private` fields behind getters and setters. | A TypeScript field is enumerable, so `for (k in mc) delete mc[k]` deleted the Shim's own state. | `3a95af2` |

### Block D: Translate

| # | Decision | Reason | Source |
|---|---|---|---|
| D21 | `x as C` is `null` when `x` is no `C`. Primitives, `Class`, `Function`, `Vector`, `XML` and a class in a local keep the plain cast. | Owner decision 1; `.kiro/specs/breadth/design.md` D33. | `b8eedbc`, `f6625c3`, `d090236` |
| D22 | A function expression is an arrow in instance code and `function (this: any, ...)` in static code or a package function. An explicit `this` in an arrow gets a Diagnostic. | The arrow matches AS3 for bare member names. In static code AS3 `this` is the receiver of the call. | `2df2ae4`, `2fdebd0`, `82c6189`, `3309f4e` |
| D23 | Static fields with a non-literal initialiser are lazy. | AS3 runs static initialisers when the class is first used; JavaScript runs them when the module is evaluated, in import order. | `8a0ab80` |
| D24 | In a class that extends another, constant instance field initialisers are set on the prototype in a static block. | AS3 sets them before the constructor; a derived TypeScript field exists only after `super()`. Recorded as D42 in the breadth design. | `57fd774` |
| D25 | A name with no import binds to the only class of that simple name. Copies of one class bind the first. | AS3 does not compile such a file, so the import was dropped by the decompiler. FFDec's import list can be wider than the source's. | `a043880`, `844e73d`, `879f2c8` |
| D26 | E4X fails per statement on `main`. An XML literal is one token. | In one game two files did not parse, one of them because of E4X forms, and the omission cost 206 classes. Full E4X is open (Requirement 25.1). | `48da7e4`, `69912af` |
| D27 | Obfuscator forms are handled where they are: escaped names become identifiers, `§§` forms are statement gaps, unwritten guard registers are declared, `_temp_1.super.x` is `super.x`. | Each made a whole class fall back or throw at run time. | `fd9e187`, `1a609a8`, `e93add4`, `12e9154` |

### Block E: drawing and input

| # | Decision | Reason | Source |
|---|---|---|---|
| D28 | Blend modes `multiply`, `screen` and `add` are drawn with Pixi's WebGL blend functions. All others are drawn as normal with the Named_Limit `blend-mode-as-normal:<mode>`. A timeline placement sets the mode only when it has one or it changed, so a mode set by script is kept. | A paper texture laid over the art with `multiply` was drawn opaque. The Pixi picture was not checked in the commit. | `8eb5b30`, `e06885d` |
| D29 | `mask` clips through the backend's `setMask`. A mask has one owner. A mask that is not on the display list does not clip and records `mask-not-on-display-list`. | A mask shape was drawn as art over the picture. | `def73a9` |
| D30 | A timeline shape is hit inside its painted outline. The bounding box stays as the fast reject. | A large border shape with a hole over the play area took every press. | `f76a802` |
| D31 | Drawing and measuring read the stored scale (`_scaleX`, `_scaleY`), not the `scaleX` getter. | A component that overrides `scaleX` gave NaN and was never drawn. | `1841fb3` |
| D32 | Pixi's `cut()` is called so that a hole goes to its own fill only. | `cut()` adds a hole to the instruction before as well when the last already has one. | `0799dff`, `ab9edef` |

### Block G: the rounds

| # | Decision | Reason | Source |
|---|---|---|---|
| D33 | `ALIVE` means a change of at least 1 % of the picture, idle or after input. `BLANK` means 4 colours or fewer in the final frame. | Caveat recorded in `PROGRESS.md`: a game with an idle animation and dead buttons still counts `ALIVE`. | `PROGRESS.md` "Method" |
| D34 | Rounds run alone. Totals are compared, not single games. | In r2 four apparent regressions gave the same Verdict on r1 code when rerun alone. Timing under load changes what the Play_Check sees. | `PROGRESS.md` r2 notes |
| D35 | Each new Play_Check re-measures the Baseline on the same built projects. | v2 and v3 click more spots and wait longer, so their counts are higher on unchanged code (v1 Baseline 44 or 45, v3 Baseline 55). | `PROGRESS.md` v2 and v3 sections |
| D36 | Conversion runs P at a time (P = 2 or 3); Play_Checks run one at a time. | The Play_Check is timing-sensitive. | `run-par.sh`, `run-par2.sh`, `PROGRESS.md` r8 |
| D37 | The harness and results stay outside the repository. | The games are third-party works and are not committed. | `../swf-test-games/` |
| D38 | A class the owner decided to cut is replaced by a generated stand-in, not left out. The table of cut classes names each class, the import that marks it, and its Named_Limit; today it has one row, `com.gme.GameMusicEmu` when it imports libgme (`sample.libgme` or `cmodule.libgme`). A row may give AS3 bodies for named methods of the stand-in, as part of the decision that cuts the class: GameMusicEmu's `recordTrack` writes silence (owner decision 21, Requirement 24.4). | Leaving the class out also leaves out every class that imports it: in mario_crossover_3 that was 71 game classes, down to `MegaManProjectile`. A stand-in with the same members keeps them, and the Named_Limit says what does not work (owner decision 9). | Task 53 |
| D39 | `describeType` is partial: constants, public variables, and the public static accessors of a class. The Translator writes `describeType(v)` as `(getDefinitionByName('flash.utils.describeType'))(v)`. When a class calls it, Emit writes a `describeType` function into `src/classes.ts`, with each class's constants (name and AS3 type, in source order) and public static accessors (name, access from which of get and set exist, AS3 type from the getter's return or the setter's parameter, in source order), and registers it under `flash.utils.describeType`. `declaredBy` is the class's own `pkg::Name`. A type the Translator cannot qualify is given as written. The inherited `prototype` accessor is left out, under the same Named_Limit. Public variables (owner decision 16) are recorded with the constants, in source order, marked as variables, and written as `<variable name="n" type="T"/>`: the static ones for a class, and for an instance those of its class and then of each base class, found by walking the prototype chain as for instance constants. A variable carries `name` and `type` only (no `declaredBy`; not read in Ruffle, not measured). A variable of a base that is a Shim class is not listed, because only translated classes are recorded. Public instance accessors (owner decision 17) are recorded as the static ones are, with the static flag false, and written for an instance: the walk along the prototype chain keeps one entry per name, joins the access of a getter and a setter declared in different classes of the chain, and gives `declaredBy` as the most derived class that declares one (what Flash writes there for a split pair was not read in Ruffle and not measured). The accessors Flash lists for a Flash base class (`x`, `alpha` of a Sprite and the like) are not listed, for the same reason as its variables. | Owner decisions 11, 12, 16 and 17. The registry and the E4X XML already exist, so neither the Shim nor the Runtime changes. Flash also registers the function under that name. | Tasks 55, 63 |
| D40 | Embedded binary data (Requirement 9.6). Convert reads each `DefineBinaryDataTag` of the structure dump (id in `tag`, bytes in `binaryData` as hex) and stages the bytes of every character a class is linked to as `assets/binary/<id>.bin` in the work directory. Emit keeps an entry when its class is emitted and is not data of a cut class (`dataPackages` of the row in `CLASS_CUTS`), copies the kept files to `assets/binary/<id>.bin` and writes `export const embeddedBinaries: ReadonlyArray<readonly [Function, string]>` (class, path relative to `assets/`) into `src/classes.ts`. **Template part (not ours):** `template/runtime/embeddedBinaries.ts` exports `loadEmbeddedBinaries(list, assetBase = 'assets/')`: it fetches each file as an ArrayBuffer, records the Named_Limit `embedded-binary-not-loaded:<path>` for one that fails, and calls `setEmbeddedBytesLookup(lookup)`, exported by `template/shim/ByteArray.ts`; the lookup walks from the class up its prototype chain to the nearest listed class, as the BitmapData lookup does. `template/src/main.ts` calls it right after `loadEmbeddedBitmaps`, before the Player is built: `const binaries = (classes as Record<string, unknown>).embeddedBinaries; if (Array.isArray(binaries) && binaries.length > 0) await loadEmbeddedBinaries(binaries);`. The ByteArray constructor, when `new.target !== ByteArray` and the lookup gives bytes, copies them in (each instance its own copy), sets `length` to their count and `position` to 0. | Owner decision 13. The same shape as `embeddedBitmaps` (Task 56), so the Shim stays synchronous: the bytes are there when the class is constructed, as in Flash. The music of the cut GameMusicEmu is 27 MB of mario_crossover_3's 34.7 MB and nothing reads it. | Task 64 |
| D41 | A directly placed bitmap (Requirement 9.7). Convert keeps a placement of a `DefineBits*` character whose image FFDec exported (`images/<id>.png`, `<id>_<class>.png`, `.jpg` or `.gif`) and writes the symbol `{ "type": "bitmap", "image": "images/<id>.<ext>", "width": w, "height": h }`, with the image's size in pixels read from the file. The image is copied to `assets/images/<id>.<ext>`. Scene_JSON is `formatVersion` 5 when it holds a bitmap symbol (4 or 3 otherwise, as before). **Template part (not ours):** `template/runtime/scene.ts` gets `interface BitmapSymbol { type: 'bitmap'; image: string; width: number; height: number }` in the symbol union, `formatVersion` 5, and `validateScene` checks a bitmap symbol (needs version 5; `image` matches `^images/[0-9]+\.(png|jpg|gif)$`; `width` and `height` positive integers). `template/src/main.ts` decodes the image of every bitmap symbol before the Player starts, as `loadEmbeddedBitmaps` does, and hands the Player the pixels by symbol id. `Player.createChild` builds, for an entry whose symbol is a bitmap, `new Bitmap(bitmapData)` with a new BitmapData of `width` by `height` holding those pixels (one per instance), registers its node, and names it like a shape (the next Default_Instance_Name when the entry has no name). The placement's matrix, colour transform and the rest apply to that Bitmap as to any child. Two more Player spots must know the type: `withoutUnrenderableEntries` (player.ts) treats every symbol that is not a shape, text or button as a sprite and maps its `frames`, so a bitmap symbol must be passed through as it is; and `canRender` must accept an entry whose symbol is a bitmap. The type union of `SceneJson.symbols` gets `BitmapSymbol` with that change (`SceneSymbolWithBitmap` is the writer's union until then). **Until the Player part lands**, a scene with a bitmap symbol passes `validateScene` and then stops the Player: its constructor throws `Cannot read properties of undefined (reading 'map')` in `withoutUnrenderableEntries` (mario_crossover_3, measured), so the Convert part and the Player part go to `main` together. | Owner decision 13. A SWF may place a bitmap character directly (PlaceObject3 with `placeFlagHasImage`; mario_crossover_3 sprite 128 places character 127, and 45 such placements were dropped). Code reads it as a `Bitmap` child (`getChildAt(0) is Bitmap`, `bitmapData.clone()`). Not checked against Flash: whether two placements share one BitmapData, and the smoothing of a placed bitmap. | Task 65 |
| D42 | A field written before `super()` is seen during it (Requirement 18.6 as amended, owner decision 15). For each instance field `f` that a constructor writes in statements it runs before `super(...)`, Translate resolves the translated class `D` that declares `f` through the member tables (a field or constant, not an accessor; the program-wide tables of `planTranslate`, so the single-file path keeps the old form). `D`'s `static` block installs once, on `D.prototype`, a non-enumerable stack `__pre$f` and an accessor `f`: its getter gives the value of the newest stack entry whose prototype is `Object.getPrototypeOf(this)`, else the value `f` had without it (the D42 constant default or fresh-collection getter, else `undefined`); its setter defines `f` as the instance's own writable, enumerable, configurable property. The writing constructor, after its pre-super statements, pushes `{ p: new.target.prototype, v: __pre_f }` onto `new.target.prototype.__pre$f` (found on `D.prototype` through the chain), calls `super(...)`, pops, and assigns `this.f = __pre_f`: always for a field of its own class, and for an inherited field only when the instance has no own `f` (a base constructor that wrote `f` during the call keeps its value). Amendment (owner decision 18): the statements before `super(...)` are split at the first one that needs `this` other than through a field access (a method call, or `this` as a value); the ones before it run before the call as above, and it and every one after it run after the call, in their order. | AS3 runs the statements before `super()` and the base constructors then see the fields they wrote; JavaScript has no `this` before `super()`. The accessor is installed once, so no prototype changes while objects are constructed (a per-construction `defineProperty`/`delete` on `new.target.prototype` could put prototypes in slow mode and would shadow an accessor of the same name); `try`/`finally` around `super()` is not possible in a class with initialised properties. Entries match the instance's own prototype, so the innermost writer of one chain wins, as in AS3, and an object of another class built during the call does not see the value. Named limits as in Requirement 18.6: a thrown `super()` leaves its entry, read only for later objects of that exact class before they push their own; an unrun conditional write still assigns `undefined` after the call. Amendment (owner decision 19): a field of the constructor's own class that the statements before `super(...)` read before they write it starts with its initialiser's value. For a constant initialiser or a type default the local is declared with that constant (`let __pre_f: any = 5;`); the prototype already holds the same value (breadth D42), so nothing else changes. For a computed initialiser the local is declared with the initialiser (`let __pre_f: any = new Machine();`), the field is treated as written (stack entry during the call, assigned after it), and the field itself is emitted as `declare`, so the initialiser runs once. When the initialiser's text still holds `this` or `super`, or cannot be translated, the statement that reads the field is the first one that needs `this`, and the split of decision 18 applies there. An inherited field read first is declared with its scalar literal initialiser, else the default of its declared type, both taken from the member tables (`instanceConstants`, `instanceStartValue`); a computed initialiser of a base class has not run yet in AS3, so the type default stands for it. A name that is neither (a Shim member, an accessor, a D38 child field, a D14 hoisted field) keeps the old form: the local starts `undefined`. The other field initialisers of the class still run when `super(...)` returns, after this one, which AS3 runs in declaration order. | mario_crossover_3 `Bass`: `inheritedForceShortClassName = "MegaMan"; super();`, read by the `CustomMovieClip` constructor; `SubMc`: `this.parChar = param1; this.charNum = param1.charNum; param1.addSubMc(this); super();`. |
| D43 | Loading panel (Requirement 26, owner decision 22). `template/index.html` holds the panel (`#swf-resurrect-loading`: name, step line, bar, count, error line) and its style inline, so it is painted before any script runs; an inline script hides it for `?timelineOnly`, and writes the failure into it when the module script cannot be fetched or an error reaches `window` before the game is ready. `template/runtime/loadingPanel.ts` holds the logic with no DOM type of its own beyond the few members it uses: a step name, `done` and `total`, the text of the count, and `fail(file, error)`. `main.ts` reports each real load: the scene (1), each shape, each embedded bitmap, each embedded binary, each placed bitmap; the total is known once the scene is parsed. `loadScene`, `loadEmbeddedBitmaps`, `loadEmbeddedBinaries` and `loadPlacedBitmaps` take an optional callback called once per item. The panel is removed after the first `app.render()` of the frame loop, or when `window.__swfPlay` is set. The name: Emit replaces the text of `<title>` in `index.html` with the title (HTML-escaped), from `EmitOptions.title`, which the pipeline fills from `--title` or the SWF's file name; the panel reads `document.title`. | The module script is deferred, so only inline markup and style can be on screen during the fetch of the code, which is the longest wait of a large game. Counting items needs no `Content-Length` and no stream reader, and each count is a file that was loaded. A cached conversion on the site keeps the name of its first upload: the name is an input of the conversion. | Task 89 |
| D44 | Loading several files at a time (Requirement 26.8, owner decision 23). `template/runtime/fetchPool.ts` (new) maps a list through an async function with at most 8 calls open and returns a promise per item in the list's order. `loadScene` starts the fetch and parse of every shape through it, then awaits them in the order of `scene.symbols` and calls `backend.loadShape` and the callback in that order, so the maps and the first error are as before. `loadPlacedBitmaps`, `loadEmbeddedBitmaps` and `loadEmbeddedBinaries` do the same with their fetch and decode. | The wait was one round trip per file (about 0.2 s to the live site, 54 shapes for pacman). Eight keeps the open requests few for a game with thousands of shapes; over HTTP/1.1 the browser queues past its own limit per host. Awaiting in order keeps the error message and the backend's order of `loadShape` calls unchanged; a later failure is not reported while an earlier item still loads. | Task 92 |

## The Play_Check versions

| Version | File | What it does | From |
|---|---|---|---|
| v1 | `harness/playcheck.mjs` | 4 s idle, 4 s more, 7 clicks over the stage, Space, Enter, 5 s | r0 to r5 |
| v2 | `harness/playcheck2.mjs` | 6 by 6 click grid with edges, two passes (about 8 s and 22 s) | r6 |
| v3 | `harness/playcheck3.mjs` | Waits up to 30 s for the canvas, samples frames during the click passes, denser grid | r7 to r9 |
| v4 | `harness/playcheck4.mjs` | Clicks the centres of visible button-sized Pixi containers first (top-most first, at most 25, collected again every 5 clicks), then the v3 grid with an extra top row and left column | not yet a full Round (open) |

v4 reads PixiJS's devtools hook `__PIXI_APP_INIT__`, which every build has. It cannot see which objects listen to the mouse (comment at the top of `playcheck4.mjs`).

## Round results

From `PROGRESS.md`. Per-Batch values are percent of the Batch.

| Round | `main` commit | Play_Check | Batches | `ALIVE` |
|---|---|---|---|---|
| r0 Baseline | `2eb1b3b` | v1 | 1 to 10 | 44 or 45 of 100 (the file gives both) |
| r1 | `d423271` | v1 | 1, 2 | 12/20 |
| r2 | `7f4066e` | v1 | 1 to 3 | 15/30 |
| r3 | `57d9e1b` | v1 | 1 to 4 | 26/40 (Baseline 16/40) |
| r4 | `0799dff` | v1 | 1 to 5 | 31/50 (Baseline 21/50) |
| r5 | `492d71d` | v1 | 1 to 10 | 66/100 |
| r6 | `5246b92` | v2 | 1 to 10 | 70/100 |
| r0 Baseline | `2eb1b3b` | v3 | 1 to 10 | 55/100 |
| r7 | `aa587c3` | v3 | 1 to 10 | 77/100 |
| r8 | `726bf6f` | v3 | 1 to 10 | 80/100 |
| r9 | `879f2c8` | v3 | 1 to 10 | 79/100 |

`5246b92` (r6) is on Debug_Session branches, not on `main`.

| Batch | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | Total |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Baseline (v3) | 50 | 70 | 40 | 70 | 50 | 60 | 60 | 70 | 20 | 60 | 55 |
| r7 | 80 | 80 | 70 | 80 | 80 | 70 | 80 | 90 | 50 | 90 | 77 |
| r8 | 80 | 90 | 80 | 80 | 80 | 70 | 80 | 100 | 50 | 90 | 80 |
| r9 | 80 | 90 | 60 | 90 | 80 | 70 | 80 | 100 | 50 | 90 | 79 |

Changes between r8 and r9 recorded in `PROGRESS.md`: one game fixed; two regressed. One stopped on `hitArea is not defined` (fixed after r9 by `0203bc6`, not re-measured). One stuck on its preloader (ActionScript 1/2; fixed after r9 by `35eda9c` and `752792e`, `.kiro/specs/avm1/`, not re-measured).

Games that the test log names as stopped by a limit of the tool: one game whose Sitelock now runs and stops it (r7 note, "Left as sitelock limit"); one file of 35 MB, above the 20 MB upload limit ("too-large by design"). The r7 open list also names one game that needs its embedded SWFs (a Child_SWF is not converted) and one that needs the `Video` class (a gap by owner decision 7). Known Play_Check misses (the game plays but the v3 grid misses its start button) are listed in `PROGRESS.md` for r9 and are the reason for v4.

## Testing Strategy

The fixes are tested in this repository with synthetic inputs built in the test (SWF bytes, zips, wrappers) and with Fixture_Classes. No game of the Game_Test_Set is committed. Some test names and comments name the game that showed the fault.

| Layer | What | Where |
|---|---|---|
| Unit, Facts and Unpack | Unwrap rule cases, MochiCrypt, LZMA, ZWS facts, 64 MiB limit, FFDec options | `test/unit/unwrap.test.ts`, `test/unit/unwrapPipeline.test.ts`, `test/unit/mochiCrypt.test.ts`, `test/unit/lzma.test.ts`, `test/unit/readFacts.test.ts`, `test/unit/embeddedSwf.test.ts`, `test/unit/embeddedGap.test.ts`, `test/unit/pipelineObfuscated.test.ts`, `test/unit/unpack.test.ts`, `test/unit/pipelineFacts.test.ts`, `test/unit/spawnFfdecOptions.test.ts` |
| Property | Wrapper chains, side-file paths, zip round trip, local URLs, import hazards, import plan | `test/property/unwrap.property.test.ts`, `test/property/sidePaths.property.test.ts`, `test/property/unzip.property.test.ts`, `test/property/localUrl.property.test.ts`, `test/property/initHazards.property.test.ts`, `test/property/importPlan.property.test.ts` |
| Unit, side files and loading | Side-file rules and copy, URL loaders, `loadBytes`, loader info, preloader events | `test/unit/sideFiles.test.ts`, `test/unit/netShim.test.ts`, `test/unit/loaderLoadBytes.test.ts`, `test/unit/loaderContextStub.test.ts`, `test/unit/stage.test.ts`, `test/unit/movieLoadEvents.test.ts`, `test/unit/uncaughtErrorEvents.test.ts` |
| Unit, Shim | One file per class or member group, for example `test/unit/matrix.test.ts`, `test/unit/matrix3D.test.ts`, `test/unit/byteArray.test.ts`, `test/unit/zlib.test.ts`, `test/unit/bitmapData.test.ts`, `test/unit/bitmapFill.test.ts`, `test/unit/flashProxy.test.ts`, `test/unit/microphoneStub.test.ts`, `test/unit/capabilities.test.ts`, `test/unit/applicationDomain.test.ts`, `test/unit/qualifiedNames.test.ts`; table pins in `test/unit/flashApiTable.test.ts`, `test/unit/flashApiGap.test.ts`, `test/unit/shimMembers.test.ts`, `test/unit/shimMovieClip.test.ts` | `test/unit/` |
| Unit, Translate | One file per rule, for example `test/unit/interfaces.test.ts`, `test/unit/isPrimitive.test.ts`, `test/unit/switchTry.test.ts`, `test/unit/functionExpr.test.ts`, `test/unit/functionExprThis.test.ts`, `test/unit/fieldInitOrder.test.ts`, `test/unit/importPlan.test.ts`, `test/unit/ambiguousCopies.test.ts`, `test/unit/vectorValueE4x.test.ts`, `test/unit/xmlLiteralToken.test.ts`, `test/unit/obfuscatorGuards.test.ts` | `test/unit/` |
| Unit, Runtime and Convert | FakeBackend and pure geometry: `test/unit/pixiBackend.test.ts`, `test/unit/curveDetail.test.ts`, `test/unit/evenOddCurves.test.ts`, `test/unit/blendModeRuntime.test.ts`, `test/unit/blendModePlacement.test.ts`, `test/unit/displayObjectMask.test.ts`, `test/unit/shapeOutlineHit.test.ts`, `test/unit/spriteHitArea.test.ts`, `test/unit/spriteDrag.test.ts`, `test/unit/storedScale.test.ts`, `test/unit/scriptFocusTyping.test.ts`, `test/unit/convertEditText.test.ts` | `test/unit/` |
| E2E with real FFDec | A synthetic wrapper around `clickgoto`; side files with a junction refused; kill-tree on timeout | `test/e2e/unwrap.e2e.test.ts`, `test/e2e/sideFiles.e2e.test.ts`, `test/e2e/killTree.e2e.test.ts` |
| Web | Zip upload, unwrap and side-file texts, refusal without a process, measured text, prewarm | `test/web/zipUpload.test.ts`, `test/web/unzip.test.ts`, `test/web/unwrapText.test.ts`, `test/web/sideFilesText.test.ts`, `test/web/factsRefusal.test.ts`, `test/web/measuredText.test.ts`, `test/web/prewarm.test.ts`, `test/web/resultStates.chromium.test.ts` |
| Regression floors | Existing score floors, unchanged by this work | `test/unit/clickgotoReplay.test.ts`, `test/e2e/overallMatch.e2e.test.ts` |
| Real games | The Rounds | `../swf-test-games/harness/` (outside the repository) |

Two cases failed in several full-suite runs of this period and are named in the merge commits as known: "2 known click_block failures only" (`976a9ce`, `ee3bb5e`, `0d67c9b`). This spec does not say whether they pass today.

## Open_Items

| # | Item | State |
|---|---|---|
| O1 | E4X, first-version scope (owner decision 5) | Done (Task 45) once the local E4X branch is on `main`. The named gaps stay per-statement errors: user namespaces on XML, `describeType`, `xml += <b/>`, compound or `++` on an attribute, and stores into query results. Re-check: three games better (happy-wheels, dumb-ways-to-die, jacksmith-14015), none worse. Not run: full suite. |
| O2 | Re-measure r9 and the Baseline with Play_Check v4 | `results/r9-v4.tsv` has 18 of 98 rows. `PROGRESS.md` resume notes give the commands. |
| O3 | Round 10 with v4 on current `main`, then a deploy of the live host | Not started. |
| O4 | Cut GameMusicEmu and libgme (Alchemy) so a game that has them runs without music | Decided by the owner on 2026-12-03 ("yeah cut the gamemusicemu please"; owner decision 9). The Translator replaces `com.gme.GameMusicEmu` with a generated stand-in that records the Named_Limit `class-cut:com.gme.GameMusicEmu` (D38, Requirement 24.4). Games: mario_crossover_3 and super-mario-crossover. Done with Task 53. |
| O5 | Checks that commit bodies name as not done | Pixels of `BitmapData.draw` in a browser (`2b6ea58`); the Pixi picture of blend modes (`e06885d`); a real game loading side files in a browser (`9e4c2d7`, `727427a`); a real zip upload in a browser (`685c701`); the full suite after several Shim and Runtime commits of 2026-12-03 (their bodies say "Not run: full suite"). |
| O6 | A class that extends a translated Proxy subclass does not list its own declared fields | Known limit of as3-coverage D21. |
| O7 | Sitelock as a Named_Limit id in code | Today recorded only in the test log (Requirement 24.1). |
| O8 | ssf2 (`ssf2_20201202_1701`) needs networking | Named limit, not to be fixed (owner decision 10: "keep the network out of the scope"). `TLSSocket` extends `flash.net.Socket`, a gap with no stub, so 126 classes are left out (round 10; Requirement 24.5). |
