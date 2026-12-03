# Implementation Plan: avm1

Written on 2026-12-03 after the work, from the commit history; each task names the commits that did it.

## Overview

Language: TypeScript (strict). This plan is a record, not a plan made before the work. The ActionScript 1/2 (AVM1) path was built from 2026-11-30 to 2026-12-03 without a spec; this file lists what was done as tasks, groups the commits that did each, and names the tests that cover it. Every done task is `- [x]`. The last block lists, as `- [ ]`, only the things the commit messages themselves say are not done.

The tasks are in six blocks, in the order the work went:

- **Block A, model and translator** (Tasks 1 to 6): the Script_Model, the Export_Table and the AVM1_Translator, proven on real FFDec output.
- **Block B, runtime** (Tasks 7 to 12): `template/avm1/`, proven on 21 Ruffle tests translated by hand before the translator was joined.
- **Block C, pipeline, emit and verify wiring** (Tasks 13 to 23): Unpack, Emit, the AVM1 branch, the Scoreboard, the Corpus_Script, Verify, the gate for large projects and the texts.
- **Block D, Flash behaviour from the Ruffle_Corpus** (Tasks 24 to 35): rules found by running the whole Ruffle avm1 corpus; each commit names the Ruffle test that shows its rule.
- **Block E, real-game fixes** (Tasks 36 to 48): rules found by converting and playing Local_Games by hand in headless Chromium.
- **Block F, side files, LoadVars, SharedObject and text fields** (Tasks 49 to 54).
- **Open items** (Tasks 55 to 62): not done, as the commits say.

Three merge commits carry commits of Blocks E and F from other branches into `main` and add no work of their own: `57d2ebf` (Tasks 50, 51 and the stroke fix `759f9bf`), `976a9ce` (Tasks 43, 44, 52, 53) and `2d9dc37` (integration of `fix-as2-games` and `fix-as3-names`).

Measured on the Ruffle_Corpus (727 tests with `test.swf` and `output.txt`): 108 give their trace exactly after Block C (`caa1368`), 186 after Block D (`e1202e7`). No later corpus run is recorded in the commits.

## Tasks

### Block A: model and translator

- [x] 1. Translate: read AS1/2 scripts into Script_Units
  - `readAvm1Scripts` reads FFDec's `scripts/` and the `swf2xml` dump into one unit per `.as` file, with kind, owner, frame, events and class name. Path shapes read in FFDec 26.4.0 exports of the Ruffle avm1 tests. Event records keep record order, `DoInitAction` units keep tag order, unknown shapes are left out. Shared types in `src/avm1/types.ts`.
  - Measured: 1481 `.as` files of 728 AS1/2 Ruffle tests gave 1481 units.
  - Commits: `98346f0`
  - Tests: `test/unit/avm1PipelineModel.test.ts` (with the two order and id properties).
  - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5_

- [x] 2. Translate: translate Script_Units to TypeScript
  - `translateAvm1Unit(unit, { swfVersion })` gives the body of `(self, s, rt) => void` or Named_Problems. Recursive-descent parser over the AS3 tokenizer; free names through `s`; semantic operations through `rt`; classes on `_global` with `rt.extends` and `rt.implements`; long scripts split for TS2563; calls that leave the movie are Named_Limits. `src/emit/avm1Files.ts` renders unit files for the tests. A test-only stand-in runtime in `test/support/avm1StandIn/`.
  - Measured: 1383 of 1481 units translated and type-checked against the stand-in types.
  - Commits: `dab833c`
  - Tests: `test/unit/avm1Translate.test.ts`, `test/property/avm1Translate.property.test.ts`.
  - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6, 4.7, 6.1, 6.4_

- [x] 3. Test: run the model and translator on real FFDec output
  - Unpacks the 13 fixtures with FFDec (`acceptAvm1`), checks one unit per `.as` file, the `clip_events` record order, the `mouse_events` button events and the `extends_chain` class order, translates every unit, type-checks them, and runs two of them with the stand-in to `output.txt`.
  - Commits: `19649c4`
  - Tests: `test/e2e/avm1Translate.e2e.test.ts`.
  - _Requirements: 2.7_

- [x] 4. Pipeline: pass the ExportAssets names to `startAvm1`
  - The dump reader keeps every `ExportAssets` name with its id. `src/avm1/model/exports.ts` builds the Export_Table; ambiguous groups are left out as one `avm1-limit` entry. Emit writes `avm1Exports` into `src/avm1/index.ts`; `main.ts` passes it to `startAvm1`. The Scoreboard reached 13 of 13 with this commit.
  - Commits: `a482fda`
  - Tests: `test/unit/avm1PipelineModel.test.ts` (table rules and property), `test/unit/avm1PipelineEmit.test.ts`, `test/unit/avm1Pipeline.test.ts`, `test/e2e/avm1PipelineScoreboard.e2e.test.ts` (`attach_movie` index holds `"Clip": 2`).
  - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.5, 8.2_

- [x] 5. Translate: keep `duplicateMovieClip` and its kin as global calls
  - The global forms of `duplicateMovieClip`, `removeMovieClip` and `startDrag` go out as free calls through `s` with the arguments as written; the runtime resolves the target and takes off the 16384.
  - Commits: `21a4645`
  - Tests: `test/unit/avm1Translate.test.ts`; Scoreboard `duplicate_movie_clip`.
  - _Requirements: 5.1_

- [x] 6. Test: type-check translated units against the real contract
  - The stand-in registry is removed; `typeCheckUnits` checks against the real contract types and a registry facade pinned to `template/avm1/registry.ts`, so the unit test stays under vitest's 5 s limit. The full check against the whole runtime stays in the gate.
  - Commits: `9ed8999`, `2cb5604`
  - Tests: `test/unit/avm1Translate.test.ts` (facade pinned to the registry), `test/support/avm1TypeCheck.ts`.
  - _Requirements: 9.5_

### Block B: runtime

- [x] 7. AVM1: add the ActionScript 1/2 runtime under `template/avm1`
  - Contract types, the Scope_Chain Proxy, the Rt_Helpers, clip and button Proxies over Shim display objects, `_global`, `registerAvm1Script` and `startAvm1`. The AVM1_Engine runs after each frame step through one additive Player hook, `setAvm1Hooks`; with no hook the Player runs as before. Unimplemented names are stubs recording `avm1-unsupported:<name>`.
  - Commits: `c69b101`
  - Tests: covered by Tasks 8 and 9; `player`, `playerButtons`, `hoverEvents`, `emit` and `fixtureProjectTypecheck` tests still passed.
  - _Requirements: 10.1, 10.2, 10.3, 10.8_

- [x] 8. Test: Ruffle tests translated by hand, run on the runtime
  - 21 Ruffle tests (`goto_frame`, `timeline_function_def`, `clip_events`, `set_interval`, `goto_frame2`, `goto_frame_number`, `goto_label`, `goto_methods`, `execution_order1` to `4`, `attach_movie`, `duplicate_movie_clip`, `remove_movie_clip`, `button_children`, `mouse_events`, `unload_clip_event`, `extends_chain`, `clip_event_propagation_order`, `mouse_listeners`) with `scene.json`, a hand translation and `PROVENANCE.md`. Two runtime fixes came with them: `rt.implements` throws on a missing interface, and `addListener` keeps a listener in place.
  - Commits: `0cdcfdf`, `4344979`, `0e94b51`, `a981ce8`, `ddfbec2`
  - Tests: `test/unit/avm1Runtime.reference.test.ts`, `test/unit/avm1Runtime.fixtures.test.ts`, `test/e2e/avm1RuntimeScenes.e2e.test.ts`, `test/support/avm1RuntimeHarness.ts`.
  - _Requirements: 10.6, 10.11, 18.3_

- [x] 9. Test: unit and property tests for the runtime parts
  - Values by SWF version, the action queue, and the engine on synthetic scenes (scope, `with`, closures, rt, Named_Limits, keys, mouse, `startDrag`, depths, `onEnterFrame`, `Color`, `hitTest`, goto from a handler, `setInterval`). The property test found the print-exponent bug, fixed first.
  - Commits: `599266a`, `1ee8fb3`
  - Tests: `test/unit/avm1Runtime.values.test.ts`, `test/unit/avm1Runtime.engine.test.ts`, `test/property/avm1Runtime.property.test.ts`, `test/support/avm1RuntimeScene.ts`.
  - _Requirements: 10.4, 10.12_

- [x] 10. AVM1: look names up without case for SWF 6 and earlier
  - Scope chain, clip variables, children, path names, clip methods and `_global` match without case below SWF 7; plain objects keep their case (`avm1-swf6-object-case`).
  - Commits: `2663299`
  - Tests: `test/unit/avm1Runtime.engine.test.ts` (same script as SWF 6 and SWF 7).
  - _Requirements: 10.7_

- [x] 11. AVM1: read keyPress events as `keyPress:<SWF key code>`
  - The engine maps SWF key codes to the Flash key codes the Player dispatches; letters fire whatever their case (`avm1-keyPress-case`).
  - Commits: `d8ef56b`
  - Tests: `test/unit/avm1Runtime.engine.test.ts` (keyboard test).
  - _Requirements: 2.6, 13.1_

- [x] 12. AVM1: fit `startAvm1` to the translator's units and class shape
  - The registry re-exports the types; a failed class unit is taken off `_global` before its retry; `DoInitAction` units run in tag order, init-clip units once.
  - Commits: `3fd8709`
  - Tests: `test/unit/avm1Runtime.engine.test.ts` (subclass before superclass, missing superclass named).
  - _Requirements: 10.5_

### Block C: pipeline, emit and verify wiring

- [x] 13. Unpack: accept a dump that is not AS3 when asked
  - With `acceptAvm1` the `NotAs3Error` check is skipped, the result carries `avm1: true`, and `scripts/` is not required.
  - Commits: `96fe822`
  - Tests: `test/unit/unpackErrors.test.ts`.
  - _Requirements: 1.2, 1.3_

- [x] 14. Emit: write the AVM1 unit files, their index and the AVM1 start
  - `src/avm1/<id>.ts`, `src/avm1/index.ts`, and `main.ts` patched by `patchMainForAvm1`, which throws on a missing anchor. Without the `avm1` field the plan is unchanged and AS3 output stays byte-identical.
  - Commits: `35d3d04`
  - Tests: `test/unit/avm1PipelineEmit.test.ts`, `test/unit/emit.test.ts`.
  - _Requirements: 1.5, 8.1, 8.2, 8.3, 8.4_

- [x] 15. Pipeline: take the AVM1 path for ActionScript 1/2 files
  - The Facts stage lets `as1-2` through; Unpack is asked with `acceptAvm1`; the AVM1 branch runs the model and translator, Emit and the gate. Units count as classes; an untranslated unit is an omitted candidate with an `untranslated-code` gap; translator limits are `avm1-limit` entries; Convert's "button actions are ignored" entry is dropped for translated buttons. `docs/outcome.md` describes the path.
  - Commits: `99ff220`
  - Tests: `test/unit/avm1Pipeline.test.ts`, `test/unit/readFacts.test.ts`, `test/property/facts.property.test.ts`, `test/unit/pipelineFacts.test.ts`, `test/e2e/hostileFixtures.e2e.test.ts`, `test/web/outcomes.e2e.test.ts`.
  - _Requirements: 1.1, 1.4, 7.1, 7.2, 7.3, 7.4, 7.5, 7.6_

- [x] 16. Test: the AVM1 Scoreboard with 13 Ruffle fixtures
  - 13 Ruffle tests copied unchanged with `PROVENANCE.md`; the Scoreboard runs the real Pipeline and the built project headless and compares the trace. First with five asserted, then all 13 asserted on the real runtime with no fallback to the stand-in. A later commit restored the LF line endings of `PROVENANCE.md`.
  - Commits: `8b2dc12`, `9ed8999`, `2c29909`
  - Tests: `test/e2e/avm1PipelineScoreboard.e2e.test.ts`, `test/support/avm1ScoreRunner.ts`.
  - _Requirements: 18.1, 18.2_

- [x] 17. Scripts: measure the AVM1 path on the whole Ruffle avm1 corpus
  - `scripts/avm1-corpus.ts` runs every test in its own process with a time bound, classes each result, resumes from per-test files and prints the counts and causes. AS3 files in the corpus are named; limits are counted once per test.
  - Commits: `5c8718d`, `14cb50b`
  - Tests: none in the suite; run by hand (the counts are in `caa1368` and `e1202e7`).
  - _Requirements: 18.4_

- [x] 18. Verify: AVM1 trace calls keep every line, `trace("")` included
  - `traceCallLines(args)` splits on every `\n` and removes one trailing `\r` per line; the Scoreboard runner and the corpus use it. The AS3 Replay is not changed.
  - Commits: `35de8cc`
  - Tests: `test/unit/traceCallLines.test.ts` (with a property).
  - _Requirements: 17.3_

- [x] 19. Unwrap: an ActionScript 1/2 SWF inside a wrapper is unwrapped
  - No code change: the behaviour follows from the Facts change; the tests and rule texts were updated.
  - Commits: `2f2f363`
  - Tests: `test/unit/unwrap.test.ts`, `test/unit/unwrapPipeline.test.ts`.
  - _Requirements: 1.7_

- [x] 20. Verify: frames, trace and code-drawn shapes for ActionScript 1/2 files
  - The AVM1 branch builds the Verify request with `verifyRequestOf`; the Replay runner starts a project that has `src/avm1/index.ts` as its `main.ts` does. The code-drawn scan also looks for MovieClip drawing methods in `src/avm1/`.
  - Commits: `3e778fb`, `ca60433`
  - Tests: `test/unit/avm1PipelineVerify.test.ts`, `test/e2e/verifyAvm1.e2e.test.ts`, `test/unit/verifyCodeDrawn.test.ts`.
  - _Requirements: 17.1, 17.2, 17.4_

- [x] 21. Pipeline: type-check large AVM1 projects on worker threads
  - The AVM1 branch no longer gives Emit the gate; the gate stage checks projects of 1000 units or more on up to 4 workers, and in one program below 2 workers. The e2e stage stubs were moved to the new design.
  - Measured: a 5298-unit file, emit 46 s to 1 s, gate 23 s, 0 type errors.
  - Commits: `0551897`, `9ad7d40`, `6a48a5b`
  - Tests: `test/unit/typeCheckParallel.test.ts`, `test/support/parallelGateDriver.ts`, `test/e2e/avm1PipelineScoreboard.e2e.test.ts`, `test/e2e/verifyAvm1.e2e.test.ts`.
  - _Requirements: 9.1, 9.2, 9.3, 9.4_

- [x] 22. Outcome: say what a mixed file is in the `actionscript-1-2` texts
  - The only run still refused `actionscript-1-2` is a file with AS3 code whose header does not mark it AS3; the reason and the Unpack error now say that.
  - Commits: `f1c6a20`
  - Tests: `test/web/outcome.test.ts`, `test/web/resultStates.chromium.test.ts`, `test/support/outcomeExamples.ts`.
  - _Requirements: 1.6_

- [x] 23. Web, Steering, Docs: say what the tool does with ActionScript 1/2
  - Web texts name AS1/2 as handled in part and say "scripts" on an AS1/2 run; steering no longer calls AS1/2 out of scope; the README states support with its measured number, then one section with one limit line, then the number 186; texts that said AS3 only were changed; a result nobody measured says "Raised, not measured." and "not run".
  - Commits: `169354d`, `6e006f3`, `caa1368`, `33ff07a`, `ff00d5b`, `f17f53c`, `e1202e7`
  - Tests: `test/web/outcomeText.test.ts`, `test/web/labels.test.ts`, `test/web/measuredText.test.ts`, `test/web/resultStates.chromium.test.ts`.
  - _Requirements: 18.5, 19.1, 19.2, 19.3, 19.4, 19.5_

### Block D: Flash behaviour from the Ruffle_Corpus

- [x] 24. AVM1: XML and XMLNode in the runtime
  - A lenient parser and the node properties and methods; loading and `XMLSocket` stay Named_Limits. Namespace lookup reads attributes in written order again after the `for..in` change. Three `xml_*` fixtures added to the Scoreboard.
  - Measured: 26 of 33 `xml*` Ruffle tests exact in a local run.
  - Commits: `74bf531`, `ead5738`
  - Tests: `test/unit/avm1Runtime.xml.test.ts` (with a property), Scoreboard `xml_to_string`, `xml_ignore_white`, `xml_reparenting`.
  - _Requirements: 12.1, 12.2, 18.1_

- [x] 25. AVM1: SWF 4 operators and FFDec's string and logic action words
  - Numeric SWF 4 operators and 1/0 booleans (`avm1-swf4-operators`); `add`, `eq`, `ne`, `lt`, `gt`, `le`, `ge`, `and`, `or` as string and boolean operations.
  - Commits: `58b5543`
  - Tests: `test/unit/avm1Runtime.values.test.ts`, `test/unit/avm1Translate.test.ts`.
  - _Requirements: 4.8, 11.1_

- [x] 26. AVM1: `for..in` visits the newest property first
  - `rt.keys` in AVM1 order; object literals written in reverse with values in written order; named children after variables; `addProperty` enumerable; XML attributes made last to first.
  - Commits: `c580362`
  - Tests: `test/unit/avm1Runtime.engine.test.ts`, `test/unit/avm1Translate.test.ts`.
  - _Requirements: 4.9, 11.2_

- [x] 27. AVM1: ASSetPropFlags sets every attribute, with set and clear
  - `(old & ~clear) | set`, dont-enumerate, dont-delete, read-only and the version flags; `isPropertyEnumerable`; writes never throw.
  - Commits: `795be0d`
  - Tests: `test/unit/avm1Runtime.propFlags.test.ts` (with a property).
  - _Requirements: 11.3_

- [x] 28. AVM1: small value and printing rules
  - `delete` of a missing name gives false; trailing whitespace reads NaN; `[type Object]` and a bare `_global`; array holes print undefined and `Array(-1)` is no error; `trace` breaks lines at `\r`; SWF 6+ octal strings and 32-bit hex and octal; `isNaN()`, `isFinite()`, `Boolean()` with no argument; `NaN == NaN`; `__proto__ = undefined` removes the prototype.
  - Commits: `fc8c296`, `a818aa4`, `82506c0`, `6209737`, `d635b3e`, `bcb7f86`, `1c28c51`, `07365a7`, `7585d22`
  - Tests: `test/unit/avm1Runtime.values.test.ts`, `test/unit/avm1Runtime.engine.test.ts`.
  - _Requirements: 11.4, 11.5, 11.6, 11.7, 11.9, 11.10, 11.11, 11.14, 11.15_

- [x] 29. AVM1: uncaught throw, root load event, 32-bit clip depth
  - An uncaught AVM1 throw writes `Warning: Uncaught exception, <value>`; the root gets its load event; `createEmptyMovieClip` wraps its depth to 32 bits.
  - Commits: `bd9bc6a`, `6816e1f`, `be0d721`
  - Tests: `test/unit/avm1Runtime.engine.test.ts`.
  - _Requirements: 10.9, 10.10, 11.8_

- [x] 30. Translate: refuse FFDec's placeholder for a script it could not read
  - "Not decompiled due to error" and "... due to timeout" give the Named_Problem `ffdec-not-decompiled`.
  - Commits: `33ad3f6`
  - Tests: `test/unit/avm1Translate.test.ts`.
  - _Requirements: 6.3_

- [x] 31. Translate and AVM1: `tellTarget`, `call(frame)` and `this` in SWF 6
  - `rt.tellTarget` scopes the body to the target; `call(frame)` goes through the scope; in SWF 6 and earlier the variable `this` in any case is the timeline clip.
  - Commits: `4d1e5c7`, `723a1d1`, `2bf525f`
  - Tests: `test/unit/avm1Translate.test.ts`, `test/unit/avm1Runtime.engine.test.ts`, `test/web/outcomes.e2e.test.ts`.
  - _Requirements: 5.2, 5.3, 11.12_

- [x] 32. AVM1: an AVM1 Math object instead of JavaScript's
  - AVM1 conversion of arguments by SWF version, first two converted in order, missing argument NaN, `min()` and `max()` with nothing.
  - Commits: `52c0b16`
  - Tests: `test/unit/avm1Runtime.engine.test.ts`.
  - _Requirements: 11.13_

- [x] 33. AVM1: `Object.watch` and `unwatch`
  - Commits: `e609583`
  - Tests: `test/unit/avm1Runtime.watch.test.ts`.
  - _Requirements: 12.3_

- [x] 34. AVM1: `flash.geom` classes and the `flash` package object
  - `Point`, `ColorTransform`, `Rectangle` and `Matrix` follow Ruffle's tests read for read; other `flash.*` members are class stubs that record `avm1-unsupported:<package>.<Name>`.
  - Commits: `36d47c7`, `9934f88`, `7d01178`, `85f53b4`
  - Tests: `test/unit/avm1Runtime.geom.test.ts`.
  - _Requirements: 12.4_

- [x] 35. Translate: strict equality, `with(null)` and a top-level `var` without a value
  - `===` and `!==` through `rt.strictEq`; a `with` on undefined or null skips its body; `var x;` at the top level defines the name.
  - Commits: `72c9ce8`, `5e1edf9`, `ff2d7b9`
  - Tests: `test/unit/avm1Translate.test.ts`, `test/unit/avm1Runtime.engine.test.ts`.
  - _Requirements: 4.10, 4.11, 4.12, 11.14_

### Block E: real-game fixes

- [x] 36. Runtime and AVM1: the mouse picks only buttons and button-mode clips
  - The Player hands the engine every object under the pointer; a plain clip or shape over a button passes the click; the outermost enabled button-mode clip takes the mouse from buttons inside it.
  - Commits: `76b53fa`, `57d9e1b`
  - Tests: `test/unit/avm1Runtime.engine.test.ts`.
  - _Requirements: 13.2, 13.3_

- [x] 37. AVM1: four script forms that stopped real files from running
  - A failed `tellTarget` keeps timeline actions from reaching the root (`rt.targetAction`); computed `eval` and `set` through `rt.evalPath` and `rt.setPath`; `delete` of a local; `ifFrameLoaded` always runs, listed as a limit.
  - Commits: `d423271`
  - Tests: `test/unit/avm1Translate.test.ts`, `test/unit/avm1Runtime.engine.test.ts`, `test/web/outcomes.e2e.test.ts`.
  - _Requirements: 5.5, 5.6, 5.7, 5.8, 6.4_

- [x] 38. AVM1: `getBytesTotal` of the root is the file length of the SWF
  - Emit writes the FileLength into `src/avm1/index.ts`; `startAvm1` reads it.
  - Commits: `7f4066e`
  - Tests: `test/unit/avm1Runtime.engine.test.ts`, `test/unit/avm1PipelineEmit.test.ts`.
  - _Requirements: 8.5, 13.7_

- [x] 39. AVM1: a bare `play()` or `stop()` is the built-in action
  - Every bare timeline call goes through `rt.targetAction` or `rt.timelineCall`, and the runtime calls `MovieClip.prototype` methods. Inside `with`, the with object that has the method is called first.
  - Commits: `b44597f`, `158ff07`
  - Tests: `test/unit/avm1Translate.test.ts`, `test/unit/avm1Runtime.engine.test.ts`.
  - _Requirements: 5.4, 13.5, 13.6_

- [x] 40. AVM1: a frame with clip actions of its own places a new instance
  - Commits: `407f6d0`
  - Tests: `test/unit/avm1Runtime.engine.test.ts` (fade-in case, goto case).
  - _Requirements: 13.4_

- [x] 41. AVM1: a pop from an empty stack is undefined
  - `§§pop()` in a script without `§§push` reads as undefined, limit `empty-stack-pop`; other `§§` forms stay Named_Problems.
  - Commits: `081614a`
  - Tests: `test/unit/avm1Translate.test.ts`, `test/web/outcomes.e2e.test.ts`.
  - _Requirements: 5.9, 6.2_

- [x] 42. AVM1: Sound is a silent class whose sounds end
  - Commits: `492d71d`
  - Tests: `test/unit/avm1Runtime.engine.test.ts`.
  - _Requirements: 12.7_

- [x] 43. AVM1: a getter or setter alone gets an empty function for the other
  - Commits: `f9b3585`
  - Tests: `test/unit/avm1Translate.test.ts`.
  - _Requirements: 5.10_

- [x] 44. AVM1: a property set on a built-in prototype stays out of the page's `for..in`
  - Commits: `af0ffed`
  - Tests: `test/unit/avm1Runtime.hostPrototype.test.ts`.
  - _Requirements: 11.16_

- [x] 45. AVM1: `super.m()` without `extends`, and AS2 casts of the file's classes
  - `super.m()` in a class without `extends` looks `m` up on `Object.prototype`; a one-argument call of a class of the file is `rt.cast`.
  - Commits: `c34d887`, `7f188d4`
  - Tests: `test/unit/avm1Translate.test.ts`.
  - _Requirements: 5.11, 5.12, 6.2_

- [x] 46. AVM1: a call of a path string calls the function of that clip
  - Commits: `7a44848`
  - Tests: `test/unit/avm1Translate.test.ts`, `test/unit/avm1Runtime.engine.test.ts`, `test/web/outcomes.e2e.test.ts`.
  - _Requirements: 5.13_

- [x] 47. AVM1: AsBroadcaster on classes and without `_listeners`
  - `AsBroadcaster.initialize` takes a function; broadcaster methods on a target without a `_listeners` array throw nothing.
  - Commits: `18ea6ed`, `593bab9`
  - Tests: `test/unit/avm1Runtime.engine.test.ts`.
  - _Requirements: 12.5, 12.6_

- [x] 48. Unpack and Translate: obfuscated AS1/2 files
  - Scripts with stack forms are exported again with FFDec deobfuscation and swapped when clean; section-sign names are read and keep their own text at run time; a file where any deobfuscated script holds `//unpopped` keeps its plain export.
  - Measured: `fancy-pants-world1` 368 of 368 scripts (was 246); `gunblood` 106 of 251, reaches its main menu.
  - Commits: `6658390`, `35eda9c`, `752792e`
  - Tests: `test/unit/avm1StackFormDeobfuscate.test.ts`, `test/unit/avm1Translate.test.ts`.
  - _Requirements: 16.1, 16.2, 16.3_

### Block F: side files, LoadVars, SharedObject and text fields

- [x] 49. Pipeline: copy side files for ActionScript 1/2 files too
  - The AVM1 branch copies the Side_Files, names child SWFs as `child-swf` gaps with AVM1 wording, and adds one `side-files` limit.
  - Commits: `80195d0`, `ead8202`
  - Tests: `test/unit/avm1Pipeline.test.ts`.
  - _Requirements: 15.1, 15.2_

- [x] 50. Convert: dynamic and input text fields are placed and drawn
  - Commits: `c73b04c`
  - Tests: `test/unit/convertEditText.test.ts`, `test/unit/textField.test.ts`, `test/unit/convertStaticEditText.test.ts`, `test/unit/parseStructureIds.test.ts`.
  - _Requirements: 14.1_

- [x] 51. AVM1: scripts read and write text fields, and VARIABLE binds them
  - New `template/avm1/textField.ts`; `remove_movie_clip` Reference_Test still passes with its two fields.
  - Commits: `44cc7d2`
  - Tests: `test/unit/avm1Runtime.textField.test.ts`, `test/unit/avm1Runtime.reference.test.ts`.
  - _Requirements: 14.2, 14.3_

- [x] 52. Runtime: typing into input text fields
  - New `template/runtime/textInput.ts`; focus by press, typing at the end, VARIABLE and `onChanged` after each edit, fields inherit from `_global.TextField.prototype`.
  - Commits: `499b3de`
  - Tests: `test/unit/avm1Runtime.textField.test.ts`.
  - _Requirements: 14.4, 14.5_

- [x] 53. AVM1: `SharedObject.getLocal` keeps saves in `localStorage`
  - Commits: `a7c162b`
  - Tests: `test/unit/avm1Runtime.sharedObject.test.ts`.
  - _Requirements: 15.4_

- [x] 54. AVM1: LoadVars and loadVariables read the project's side files
  - Commits: `bef909a`
  - Tests: `test/unit/avm1Runtime.loadVars.test.ts`, `test/unit/avm1Runtime.engine.test.ts`.
  - _Requirements: 15.3_

### Open items: not done, as the commits say

These are not planned work. Each names the commit that says it is not done.

- [ ] 55. Rerun the Corpus_Script after the real-game fixes
  - `d423271` says the corpus count after its change was not verified (run in progress); no later count is in the commits. The README figure, 186, is from `e1202e7`.
  - _Requirements: 18.5_

- [ ] 56. Run init-clip units when their frame is reached
  - `startAvm1` runs them at start ("Known difference" in `template/avm1/registry.ts`).
  - _Requirements: 10.5_

- [ ] 57. `tellTarget` as flat SetTarget, and a removed target clip
  - `tell_target` and `removed_base_clip_tell_target` still differ (`4d1e5c7`).
  - _Requirements: 5.2_

- [ ] 58. AVM1 `Array.join` and `toString` of holes and undefined
  - Explicit calls still use JavaScript's join; `matrix` differs in five lines for that reason (`6209737`, `85f53b4`).
  - _Requirements: 11.7_

- [ ] 59. XML loading and `XMLSocket`
  - Named_Limits only (`74bf531`).
  - _Requirements: 12.2_

- [ ] 60. Sound playback and `loadSound`
  - `Sound` is silent and `loadSound` is reported as not implemented; whether ending a sound at once is right for files that time on music is not verified (`492d71d`).
  - _Requirements: 12.7_

- [ ] 61. LoadVars `send` and POST, levels above `_level0`, SharedObject `getRemote` and `connect`
  - Named_Limits (`bef909a`, `a7c162b`). No Local_Game with its data file was tried end to end (`bef909a`).
  - _Requirements: 15.3, 15.4_

- [ ] 62. Text field formats, scrolling, `restrict`, `maxChars`, `autoSize`, border, background, password, and caret movement
  - Named_Limits `avm1-textfield:<name>` and `text-input-caret` (`44cc7d2`, `499b3de`).
  - _Requirements: 14.2, 14.4_

### Follow-up

- [x] 63. Docs: bring the README's ActionScript 1/2 lines up to date
  - Fixes design findings W1 and W2. The AS1/2 bullet now names what later commits carried over (`tellTarget`, `eval` of a computed path, text fields, `XML` and `XMLNode`, `SharedObject.getLocal`, `flash.geom` `Point`, `Rectangle`, `Matrix`, `ColorTransform`) and what is still not (sound plays silent, `loadMovie`, XML loading, other `flash.*` classes); the fixture count is sixteen; the 186 figure is dated 2026-12-02. The side-files bullet says scripts read side files with `LoadVars` and `loadVariables` (`bef909a`). The AS3 "Not yet" line no longer lists `BitmapData` drawing (`b12a9b8`, `2b6ea58`) and names the blend modes that are drawn (`e06885d`).
  - Commits: this commit.
  - Tests: none (text only). W3 and W4 (texts in `src/sidefiles/sidePaths.ts` and `src/avm1/translate/emit.ts`) are code and stay open.
  - _Requirements: 19.3, 19.6_

- [x] 64. Texts: the `side-files` limit and the translator's limits say that `LoadVars` and `loadVariables` read side files
  - Fixes design findings W3 and W4. The `side-files` entry (`avm1SideFilesLimit` in `src/sidefiles/sidePaths.ts`) now says the copies are read with `LoadVars` and `loadVariables`, and that `loadMovie`, `MovieClipLoader` and `XML.load` do not load them. `OUTSIDE_FUNCTIONS` in `src/avm1/translate/emit.ts` no longer holds `loadVariables` and `loadVariablesNum`, so a call of them is not named a call that leaves the movie; a file that is not there stays a Named_Limit at run time (`bef909a`). Requirements 6.4 and 15.2 say the same.
  - Round 10 (`015f878`), looked at for this task, no code change: `5b` stays on its loading frame because its script loads `levels.txt` with `LoadVars` and goes on only in `onLoad(true)`; the corpus holds `5b.swf` alone, so the request is a 404 and Flash would wait the same way. `questionaut` is a part of a larger movie: root frame 1 is an empty frame whose only action is `stop()` (FFDec P-code), on a black stage, and its scripts read `_root.MENU` and `_root.aQuestions`, which no script or placement in the file defines, so it waits for a host movie that is not in the corpus. Its 22 dropped placements are morph shapes inside the frame-2 sprites and do not bear on the black frame.
  - Commits: this commit.
  - Tests: `test/unit/avm1Pipeline.test.ts` (the `side-files` entry text), `test/unit/avm1Translate.test.ts` (calls that leave the movie).
  - _Requirements: 6.4, 15.2_
