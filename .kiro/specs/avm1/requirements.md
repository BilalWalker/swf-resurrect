# Requirements Document

## Introduction

This spec was written on 2026-12-03, after the work, from the commit history. The ActionScript 1/2 (AVM1) path was built between 2026-11-30 and 2026-12-03 without a spec. Nothing here was planned in this form before the code existed: each requirement below states what the code and the commit messages say the path does, and names the commits it comes from. Where a commit says something is not done or not verified, this document says so too and does not claim more.

Before this work an ActionScript 1/2 file was refused `actionscript-1-2` at Unpack. Now such a file takes its own path through the Pipeline: FFDec's exported scripts are read into script units, each unit is translated into one TypeScript function, Emit writes those functions into the project with a small AVM1 runtime (`template/avm1/`), and the same type-check gate and Verify_Stage run as for ActionScript 3. What the path does not carry over is reported by name.

The scope is the AVM1 path only: `src/avm1/`, `template/avm1/`, the AVM1 branch of the Pipeline (`src/pipeline/avm1Branch.ts` and the AVM1 parts of `src/pipeline/pipeline.ts`), the AVM1 parts of Unpack, Emit and Verify, the AVM1 fixtures under `test/fixtures/avm1/` and `test/fixtures/avm1Runtime/`, `scripts/avm1-corpus.ts`, and the texts that describe the path. The ActionScript 3 work of the same days (Shim classes, the AS3 Translator) is not part of this spec.

### Measured numbers

Only numbers that a commit message or the README states are used.

| Number | Source |
|---|---|
| 1481 `.as` files of the FFDec export of the 728 AS1/2 Ruffle avm1 tests gave 1481 units | `98346f0` |
| 1383 of 1481 units translated on the first translator, all 1383 type-checked against the stand-in types | `dab833c` |
| First corpus run: 108 of 727 Ruffle avm1 tests give their `output.txt` exactly (524 differ, 56 refused, 36 need input the runner cannot send, 2 runner errors, 1 timeout) | `caa1368` |
| Second corpus run: 186 of 727 pass (25.6 %), 446 differ, 56 refused, 36 input, 2 runner errors, 1 time limit (an earlier run on another machine gave 187; the lower number is the one written down) | `e1202e7`, README |
| 13 scoreboard fixtures at first, all 13 asserted on the real runtime; 3 XML fixtures added later (16 directories under `test/fixtures/avm1/`; the README still says "thirteen") | `8b2dc12`, `9ed8999`, `74bf531` |
| 21 Ruffle tests translated by hand and run on the runtime (`test/fixtures/avm1Runtime/`) | `0cdcfdf`, `0e94b51`, `ddfbec2` |
| 26 of 33 `xml*` Ruffle tests give their output exactly in a local run | `74bf531` |
| A 5298-unit file: emit went from 46 s to 1 s, gate stage 23 s, 0 type errors | `0551897` |
| `fancy-pants-world1`: 368 of 368 scripts translate (was 246) | `6658390` |
| `gunblood`: 106 of 251 scripts translate with the plain export kept, reaches its main menu | `752792e` |
| `mofle`: 112 of 112 scripts translated, 0 type errors, outcome `converted` | `66f1c1b` |

## Glossary

- **SWF_Resurrect**: The tool of this repository.
- **Pipeline**: The command (`npm run pipeline`, `src/pipeline/cli.ts`) that runs Facts, Unpack, Convert, Translate, Emit, the type-check gate and, with `--verify`, the Verify_Stage.
- **AVM1_Path**: The branch of the Pipeline that a file takes when FFDec's dump is not ActionScript 3.
- **FFDec**: JPEXS Free Flash Decompiler 26.4.0, run as a separate process by Unpack.
- **Script_Model**: `src/avm1/model/` (`readScripts.ts`, `dump.ts`, `exports.ts`), which reads FFDec's exported scripts and the `swf2xml` dump into Script_Units.
- **Script_Unit**: One AS1/2 script with where it runs: `Avm1ScriptUnit` in `src/avm1/types.ts`, kind `frame`, `button`, `clipEvent`, `class` or `initClip`.
- **AVM1_Translator**: `src/avm1/translate/` (`parse.ts`, `ast.ts`, `emit.ts`, `translate.ts`), entry `translateAvm1Unit`.
- **Named_Problem**: A construct the AVM1_Translator cannot carry over (`Avm1Problem`); the unit is then not translated.
- **Named_Limit**: A known difference from Flash that is reported by name and is not a gap: an `avm1-limit` entry of the Unsupported_Feature_List (translator side), or a runtime `namedLimit(id, detail)` entry such as `avm1-unsupported:<name>`.
- **Unsupported_Feature_List**: `unsupported-features.json` next to the Emitted_Project.
- **Outcome_File**: `outcome.json`, documented in `docs/outcome.md`.
- **Emitted_Project**: The Vite + TypeScript + PixiJS project written by Emit.
- **AVM1_Runtime**: The runtime in `template/avm1/` that the Emitted_Project of an AS1/2 file carries.
- **AVM1_Engine**: `template/avm1/engine.ts`, one per Player; it runs frame scripts, clip events and handlers in AVM1 order.
- **Scope_Chain**: The AVM1 scope as one Proxy (`template/avm1/scope.ts`): `with` objects, then the timeline clip, then `_global`.
- **Rt_Helpers**: The `rt` object the translated code calls (`Avm1Runtime` in `template/avm1/types.ts`).
- **Export_Table**: The map from `ExportAssets` linkage name to character id, written as `avm1Exports` in `src/avm1/index.ts`.
- **Player**: The timeline player in `template/runtime/player.ts`.
- **Shim**: The Flash API layer in `template/shim/`; the AVM1_Runtime builds its clip objects over Shim display objects.
- **Type_Check_Gate**: The in-process type check of the Emitted_Project (`src/translate/typeCheckGate.ts`).
- **Verify_Stage**: The stage that compares the Emitted_Project with the original (frames and trace).
- **Ruffle_Corpus**: The Ruffle `tests/swfs/avm1` tests at Ruffle commit `6cc7a26a` (MIT OR Apache-2.0), each with `test.swf`, `output.txt`, `test.toml` and sometimes `input.json`.
- **Scoreboard**: `test/e2e/avm1PipelineScoreboard.e2e.test.ts` over the fixtures in `test/fixtures/avm1/`.
- **Reference_Test**: A Ruffle test translated by hand into the emitted shape and run on the AVM1_Runtime (`test/fixtures/avm1Runtime/`, `test/unit/avm1Runtime.reference.test.ts`).
- **Corpus_Script**: `scripts/avm1-corpus.ts`, which runs the Pipeline and the Scoreboard's runner over every Ruffle_Corpus test.
- **Side_Files**: The files given with `--side-files <dir>` or in a zip upload, copied into `public/files/` of the Emitted_Project.
- **Local_Game**: A real AS1/2 game file used by hand on the developer's machine (not committed). Commits name them where they name them (`fancy-pants-world1`, `gunblood`, `dadnme`).

## Requirements

### Requirement 1: An ActionScript 1/2 file takes the AVM1_Path

**User Story:** As a user with an old Flash file written in ActionScript 1 or 2, I want it converted instead of refused, so that I get a project I can run.

Source: `96fe822`, `99ff220`, `35d3d04`, `2f2f363`, `f1c6a20`.

#### Acceptance Criteria

1. WHEN the Facts give `scriptVersion` `as1-2`, THE Pipeline SHALL NOT refuse the file at the Facts stage.
2. WHEN the Facts do not call a file ActionScript 3, THE Pipeline SHALL call Unpack with the option `acceptAvm1`, and Unpack SHALL then skip the `NotAs3Error` check, mark its result `avm1: true`, and not require a `scripts/` folder.
3. WHEN Unpack is called without `acceptAvm1`, or the dump is ActionScript 3, THE Unpack result SHALL be as before, with no `avm1` key.
4. WHEN the Unpack result is marked `avm1`, THE Pipeline SHALL run Convert, then the AVM1 translate stage (`avm1TranslateStage`, injectable), then Emit with the translated units, then the Type_Check_Gate.
5. WHEN a file is ActionScript 3, THE Pipeline SHALL leave out the template's `avm1/` directory and SHALL write the same bytes as before the AVM1_Path existed.
6. WHEN a file holds ActionScript 3 code but its header does not mark it as an ActionScript 3 movie, THE Pipeline SHALL refuse it `actionscript-1-2` with the reason "the file holds ActionScript 3 code but its header does not mark it as an ActionScript 3 movie, which is not supported".
7. WHEN a wrapper holds one SWF that is ActionScript 1/2 and passes the Facts_Reader, THE unwrap rule SHALL unwrap it and the SWF inside SHALL take the AVM1_Path.

### Requirement 2: Script_Model

**User Story:** As the author of the AVM1_Translator, I want each exported script as one unit with its owner and its order, so that the runtime can run it at the right time.

Source: `98346f0`, `d8ef56b`, `19649c4`.

#### Acceptance Criteria

1. THE Script_Model SHALL read FFDec's `scripts/` folder and the `swf2xml` dump and give one Script_Unit per recognised `.as` file, with `kind`, `owner`, `frame`, `events`, `className`, `sourcePath` and `source`.
2. THE Script_Model SHALL recognise the path shapes of FFDec 26.4.0: frame scripts, sprite frame scripts, `CLIPACTIONRECORD` and `BUTTONCONDACTION` files, `DefineButton` (v1) actions, `__Packages` classes, and `#initclip` code (`<exportName>.as`, `DoInitAction.as`, swfmill code under `__Packages`).
3. THE Script_Model SHALL pair event records with the dump so that the units of one placement or one button keep record order, and SHALL keep `DoInitAction` units in tag order.
4. IF a script file has a path of unknown shape, THEN THE Script_Model SHALL leave it out, and THE Pipeline SHALL count it as not considered (`notConsideredClasses`, gap `classes-not-considered`).
5. FOR ALL orders of the input files, THE Script_Model SHALL give the same units, and the unit ids SHALL be unique without regard to case and safe as file names.
6. THE Script_Model SHALL name the key event of `on(keyPress ...)` and `onClipEvent(keyPress ...)` `keyPress:<SWF key code>`.
7. WHEN the 13 Scoreboard fixtures are unpacked with real FFDec, THE Script_Model SHALL make every exported `.as` file one unit.

### Requirement 3: Export_Table

**User Story:** As a script author who calls `attachMovie("Clip", ...)` or `Object.registerClass`, I want linkage names to reach the runtime, so that the call finds the symbol.

Source: `a482fda`.

#### Acceptance Criteria

1. THE Script_Model SHALL keep every `ExportAssets` name with its character id, in tag order.
2. THE Pipeline SHALL group the names the way the runtime looks them up (without case for A-Z); a group that leads to one character id SHALL go into the Export_Table, and a group that leads to two or more ids (also one name exported for two ids) SHALL be left out.
3. WHEN a group is left out, THE Pipeline SHALL write one `avm1-limit` entry (tag `ExportAssets`) that names the names and the ids.
4. THE Emit stage SHALL write the Export_Table into `src/avm1/index.ts` as `export const avm1Exports`, sorted by name, with `__proto__` as a computed key, and `src/main.ts` SHALL pass it to `startAvm1`.
5. FOR ALL lists of export pairs, the table SHALL be the same in any order, no folded name SHALL be both in the table and in a conflict, and every name SHALL be accounted for.

### Requirement 4: Translated unit shape

**User Story:** As the author of the AVM1_Runtime, I want every translated unit in one fixed shape, so that the runtime can register and run any of them.

Source: `dab833c`, `c580362`, `58b5543`, `72c9ce8`, `5e1edf9`, `ff2d7b9`.

#### Acceptance Criteria

1. THE AVM1_Translator SHALL give, for a Script_Unit, either the body of one function `(self, s, rt) => void` with its Named_Limits, or the Named_Problems with their lines.
2. THE AVM1_Translator SHALL read the text FFDec prints (ES3 statements and expressions, AS2 type annotations, class and interface files) with a recursive-descent parser that reuses the AS3 tokenizer.
3. THE AVM1_Translator SHALL write a free name as `s.x`, a `var` inside a function as a TypeScript local, a top-level `var` as `s.x`, and `this` at the top level as `self`; member reads SHALL use `?.` and calls `?.()`.
4. THE AVM1_Translator SHALL send member writes, `delete`, `typeof`, `instanceof`, `new`, `for..in`, `with`, `+`, `==`, `<`, the number and boolean conversions and function literals through the Rt_Helpers by their contract names.
5. THE AVM1_Translator SHALL define a class on `_global` with `rt.extends` and `rt.implements`, and a `super` call SHALL use the superclass captured at definition.
6. WHEN a top-level script is very long, THE AVM1_Translator SHALL split it into named parts so that the type check does not stop (TS2563).
7. FOR ALL generated expressions, the translated code SHALL keep the value and the order of side effects of the source; every free name SHALL go through `s`; and the translator SHALL be total and deterministic on any text.
8. WHEN FFDec writes the string actions as words (`add`, `eq`, `ne`, `lt`, `gt`, `le`, `ge`) or the logic actions as `and` and `or`, THE AVM1_Translator SHALL compare and join as strings, and `and` and `or` SHALL read both operands and give a boolean.
9. THE AVM1_Translator SHALL write the properties of an object literal last to first, computing the values in written order.
10. THE AVM1_Translator SHALL send `===` and `!==` through `rt.strictEq`.
11. WHEN `with` is given `undefined` or `null`, THE translated code SHALL skip the body.
12. WHEN a top-level `var x;` has no value, THE translated code SHALL create `x` as undefined when no scope has it and leave an existing one alone.

### Requirement 5: Constructs carried over through the runtime

**User Story:** As a user with a real AS1/2 game, I want the script forms that old games use to run, so that the game leaves its first screen.

Source: `21a4645`, `4d1e5c7`, `723a1d1`, `d423271`, `b44597f`, `081614a`, `f9b3585`, `c34d887`, `7f188d4`, `7a44848`.

#### Acceptance Criteria

1. THE AVM1_Translator SHALL write the global forms of `duplicateMovieClip`, `removeMovieClip` and `startDrag` as plain free calls through `s` with the arguments as written, and the AVM1_Runtime SHALL resolve the target and take off the 16384 depth offset.
2. THE AVM1_Translator SHALL write `tellTarget(target) { ... }` as a body that runs with the scope of `rt.tellTarget(s, target)`, whose base clip is the target; `""` SHALL be the clip itself.
3. THE AVM1_Translator SHALL write `call(frame)` as a call through the scope.
4. THE AVM1_Translator SHALL write a bare `play`, `stop`, `nextFrame`, `prevFrame`, `gotoAndStop` or `gotoAndPlay` (no object) through the runtime: `rt.targetAction` when nothing is computed and `rt.timelineCall` for a computed frame, so a child clip or variable of the same name cannot take the call.
5. WHEN a `tellTarget` target is not found, THE AVM1_Runtime SHALL do nothing for a `targetAction` and SHALL send a `timelineCall` to the root.
6. THE AVM1_Translator SHALL write `eval` and `set` with a computed name as `rt.evalPath` and `rt.setPath`, which read dotted names from the scope and slash paths with an optional `:name`; `eval` SHALL be given the function's locals by name.
7. THE AVM1_Translator SHALL write `delete` of a local as setting it to undefined and SHALL list the difference as a Named_Limit.
8. THE AVM1_Translator SHALL always run the body of `ifFrameLoaded` and SHALL list that as a Named_Limit.
9. WHEN a script has no `§§push` anywhere, THE AVM1_Translator SHALL read `§§pop()` as undefined and list the Named_Limit `empty-stack-pop`.
10. WHEN a class property has only a getter or only a setter, THE AVM1_Translator SHALL give the missing half an empty function, as the Flash compiler does.
11. WHEN an instance method of a class without `extends` calls `super.m()`, THE AVM1_Translator SHALL write a lookup of `m` on `Object.prototype` (`s.Object?.prototype?.m?.call(this, ...)`).
12. WHEN a one-argument call has as callee exactly an AS2 class name of the file (`Avm1TranslateOptions.classNames`), THE AVM1_Translator SHALL write `rt.cast(Class, value)`; a local of that name, another argument count and the built-in conversions SHALL stay calls.
13. WHEN a call has a path string as its function name (`"../:play"()`), THE AVM1_Translator SHALL write `rt.callPath(s, path, ...args)`, and the AVM1_Runtime SHALL call the function of that clip with the clip as `this`, or give undefined when either is not found.

### Requirement 6: Named_Problems and Named_Limits of the translator

**User Story:** As a user, I want to know which scripts did not run and why, so that a converted file never hides a missing script.

Source: `dab833c`, `33ad3f6`, `99ff220`, `d423271`, `081614a`, `c34d887`.

#### Acceptance Criteria

1. WHEN a unit holds a construct the AVM1_Translator cannot carry over, THE AVM1_Translator SHALL return a Named_Problem with its construct and line, and the unit SHALL NOT be emitted.
2. THE constructs that stay Named_Problems SHALL include every `§§` form in a script that has a `§§push`, `super(...)` outside a constructor, `super` in a static method, and a property read through a path string (`getProperty("/a/b", _x)`, `target-path`).
3. WHEN FFDec wrote its placeholder for a script it could not decompile ("Not decompiled due to error" or "... due to timeout"), THE AVM1_Translator SHALL return the Named_Problem `ffdec-not-decompiled`; a script that merely throws an Error SHALL still translate.
4. THE AVM1_Translator SHALL list as Named_Limits the calls that leave the movie (`getURL`, `fscommand`, `loadMovie` and the like, but not `loadVariables` and `loadVariablesNum`, which read side files; Requirement 15.3), clip targets given as an expression, a computed `set` inside a function, `delete` of a local, `ifFrameLoaded` and `empty-stack-pop`.

### Requirement 7: Outcome and reports of an AS1/2 run

**User Story:** As the author of the web page, I want the Outcome_File of an AS1/2 run to use the same fields as AS3, so that the page can show it.

Source: `99ff220`, `169354d`, `ead8202`.

#### Acceptance Criteria

1. THE Pipeline SHALL count Script_Units as the classes of the Outcome numbers: a translated unit is clean, or loose when the gate finds errors in its own file.
2. WHEN a unit is not translated, THE Pipeline SHALL count it as an omitted candidate with one `untranslated-code` gap entry whose example names the script and the first construct not translated.
3. WHEN more than zero units exist and none translated, THE Pipeline SHALL refuse the run `nothing-translated`; WHEN no unit exists, THE Pipeline SHALL end `converted` with 0 of 0.
4. THE Pipeline SHALL write each translator Named_Limit as an `avm1-limit` entry of the Unsupported_Feature_List, a Named_Limit and not a gap.
5. WHEN a button's actions are translated, THE Pipeline SHALL drop Convert's "button actions are ignored" entry for that button.
6. THE `translation-report.json` of an AS1/2 run SHALL list the units as its classes, with `className` the unit id.

### Requirement 8: Emit of an AS1/2 project

**User Story:** As a user, I want the converted project to start the AVM1_Runtime by itself, so that `npm run dev` plays the movie.

Source: `35d3d04`, `a482fda`, `7f4066e`.

#### Acceptance Criteria

1. THE Emit stage SHALL write one file per translated unit (`src/avm1/<id>.ts`) and `src/avm1/index.ts`, which registers them with the AVM1_Runtime registry.
2. THE Emit stage SHALL patch `src/main.ts` to register the scripts before the Player is built and to call `startAvm1(player, { swfVersion, exports })` once the Player is on the stage.
3. IF an anchor line of the template `main.ts` is missing, THEN `patchMainForAvm1` SHALL throw, so that a template change cannot drop the start silently.
4. WHEN Emit is given no `avm1` field, THE emit plan SHALL be the same as before.
5. THE Emit stage SHALL write the SWF's FileLength into `src/avm1/index.ts` (`setAvm1FileLength`), and `startAvm1` SHALL read it without a change to `main.ts`.

### Requirement 9: Type check of AS1/2 projects

**User Story:** As a user with a large AS1/2 file, I want the type check to finish within the stage limit, so that the file is not refused for time.

Source: `99ff220`, `0551897`, `9ad7d40`, `6a48a5b`, `2cb5604`.

#### Acceptance Criteria

1. THE Pipeline SHALL run the Type_Check_Gate on an AS1/2 project as for ActionScript 3, in the gate stage and not inside Emit.
2. WHEN a project has at least 1000 AVM1 units, THE Type_Check_Gate SHALL check the units on worker threads (at most 4, half the cores), each worker a program of the runtime and one chunk of units, while the main thread checks everything else.
3. THE parallel check SHALL report the same set of errors, in the same order, as one program.
4. WHEN fewer than 2 workers would be used, THE Type_Check_Gate SHALL check the project in one program.
5. THE translator tests SHALL type-check units against the real contract types (`template/avm1/types.ts`) and a registry facade pinned to `template/avm1/registry.ts`.

### Requirement 10: AVM1_Runtime core

**User Story:** As a user, I want the translated scripts to run in Flash's order over the same display list, so that the movie behaves as it did.

Source: `c69b101`, `4344979`, `a981ce8`, `599266a`, `1ee8fb3`, `2663299`, `3fd8709`, `bd9bc6a`, `6816e1f`.

#### Acceptance Criteria

1. THE AVM1_Runtime SHALL hold the contract types (`Avm1Object`, `Avm1Scope`, `Avm1Runtime`), the Scope_Chain, the Rt_Helpers with the exact contract names, clip and button objects as Proxies over Shim display objects (display properties, path names, children by instance name, `MovieClip` and `Button` prototypes), `_global` with `trace`, timers, `Key`, `Mouse`, `Stage`, `Color` and the constructors, and `registerAvm1Script` and `startAvm1`.
2. THE Player SHALL get one additive hook, `setAvm1Hooks`, called after each frame step and each pointer entry; WHEN no hook is installed, THE Player SHALL run exactly as before.
3. THE AVM1_Engine SHALL run after each frame step, compare each clip with what it last saw, and queue unload events, frame scripts, clip events and handler methods in AVM1 order: newest clip first, initialize and construct before the rest.
4. THE action queue SHALL run by priority, first in first out inside a priority, and SHALL drop the actions of a removed clip except its unload actions.
5. THE `startAvm1` function SHALL run class and init-clip units in registration order, init-clip units once; a class unit that throws SHALL be taken off `_global` and retried after the others while each pass defines one more.
6. IF an interface in `rt.implements` is not defined yet, THEN `rt.implements` SHALL throw, so that the retry defines the class with it.
7. WHEN the SWF version is below 7, THE AVM1_Runtime SHALL look names up without case in the Scope_Chain, clip variables, child instance names, path names, clip methods and `_global`; plain objects and arrays SHALL keep their case, recorded as the Named_Limit `avm1-swf6-object-case`.
8. WHEN the AVM1_Runtime does not implement a name AVM1 has, THE AVM1_Runtime SHALL define a stub that records the Named_Limit `avm1-unsupported:<name>`.
9. WHEN a value thrown by the script's own `throw` is caught by nobody, THE AVM1_Runtime SHALL write `Warning: Uncaught exception, <value>` to the trace; a JavaScript Error SHALL only be reported.
10. THE AVM1_Engine SHALL queue the root's load event after its first frame's script and the tree that frame built.
11. `AsBroadcaster.addListener` SHALL add a listener only when it is not in `_listeners` yet and SHALL return true.
12. THE number-to-string rule SHALL take the exponent from the number rounded to 15 digits.

### Requirement 11: Values and built-ins as the Ruffle_Corpus shows them

**User Story:** As a user, I want traces and computations to give what Flash gives, so that game logic takes the same branches.

Source: `58b5543`, `c580362`, `795be0d`, `fc8c296`, `a818aa4`, `82506c0`, `6209737`, `be0d721`, `d635b3e`, `bcb7f86`, `1c28c51`, `2bf525f`, `52c0b16`, `07365a7`, `7585d22`, `af0ffed`.

#### Acceptance Criteria

1. WHEN the SWF version is 4, THE AVM1_Runtime SHALL use the numeric SWF 4 operators (a string reads as its leading decimal number, 0 when none; Equals reads the right side first) and print a boolean as 1 or 0, and SHALL record the Named_Limit `avm1-swf4-operators`.
2. `rt.keys` SHALL list the newest property first and the inherited names before the own ones; a clip's named children SHALL follow its variables, the last placed first; `addProperty` properties SHALL be enumerable.
3. `ASSetPropFlags` SHALL keep each property's attributes as `(old & ~clear) | set`, with 1 dont-enumerate, 2 dont-delete, 4 read-only and the version flags 128, 1024, 4096, 8192, 16384 and 256; only null SHALL mean every name; `isPropertyEnumerable` SHALL exist; writes SHALL never throw on a read-only property.
4. `delete` of a name that is not there SHALL give false.
5. A string with a number followed by whitespace SHALL read as NaN; only leading whitespace SHALL be skipped.
6. An object with no `toString` to call SHALL print as `[type Object]`; `_global` SHALL have a null prototype; `Object()`, `Object(undefined)` and `Object(null)` called as functions SHALL return such a bare object; an object with neither `valueOf` nor `toString` SHALL equal null and undefined.
7. An array SHALL print each index up to its length, a hole as undefined, reading only its own elements; `Array(n)` with a negative or fractional n SHALL give an empty array without an error.
8. `createEmptyMovieClip` SHALL read its depth as a 32-bit integer and wrap it.
9. `trace` SHALL end a line at each carriage return.
10. WHEN the SWF version is 6 or later, a string with a leading 0 and only octal digits SHALL read as octal, and octal and `0x` hexadecimal SHALL keep the low 32 bits as a signed integer before the sign is applied.
11. `isNaN()` and `isFinite()` with no argument SHALL treat it as NaN, and `Boolean()` with no argument SHALL give undefined.
12. WHEN the SWF version is 6 or earlier, reading the variable `this` in any case SHALL give the timeline clip.
13. `_global.Math` SHALL be an AVM1 object whose functions convert their arguments with the AVM1 conversion of the file's SWF version, convert the first two in order, read a missing argument as NaN, and give Infinity and -Infinity for `min()` and `max()` with nothing.
14. `==` of two NaN numbers SHALL be true (SWF 4's numeric Equals keeps NaN unequal), and `rt.strictEq` SHALL be true for two NaN numbers.
15. WHEN a script sets `__proto__` of a plain object to undefined or null, THE AVM1_Runtime SHALL remove its prototype.
16. WHEN AVM1 code writes a new property on a JavaScript built-in prototype (Object, Array, Function, String, Number, Boolean), THE AVM1_Runtime SHALL define it non-enumerable in JavaScript while AVM1's `for..in` and `ASSetPropFlags` still see it.

### Requirement 12: Built-in classes of the AVM1_Runtime

**User Story:** As a user whose file uses XML, geometry classes, watchers, broadcasters or sound, I want those classes to work or to say what they do not do.

Source: `74bf531`, `ead5738`, `e609583`, `36d47c7`, `9934f88`, `7d01178`, `85f53b4`, `18ea6ed`, `593bab9`, `492d71d`.

#### Acceptance Criteria

1. `XML` and `XMLNode` SHALL parse leniently (comments dropped, CDATA as text, xmlDecl and DOCTYPE kept, `ignoreWhite`, the documented status codes, the five named entities and numeric ones) and SHALL have the node properties and methods named in commit `74bf531`; namespace lookup SHALL read attributes in written order.
2. WHEN a script calls XML loading (`load`, `send`, `sendAndLoad`, byte counts, `addRequestHeader`) or `XMLSocket`, THE AVM1_Runtime SHALL record a Named_Limit.
3. `Object.watch` SHALL make the property an accessor that passes every write through the watcher `fn(name, oldValue, newValue, userData)` and stores its result; `unwatch` SHALL give true once and leave a plain property.
4. `flash` SHALL be a package object: `flash.geom.Point`, `ColorTransform`, `Rectangle` and `Matrix` SHALL be real classes that follow Ruffle's tests read for read, and any other member at any level SHALL be a class stub that records `avm1-unsupported:<package>.<Name>` when used.
5. `AsBroadcaster.initialize` SHALL take a function (a class) as well as an object.
6. WHEN `_listeners` is missing or not an array, `addListener` SHALL keep nothing and return true, and `removeListener` and `broadcastMessage` SHALL return false, with no error.
7. `Sound` SHALL be a silent class that records the Named_Limit `avm1-sound-silent` once, keeps volume and pan, and runs `onSoundComplete` once on the next frame step for a sound that was attached and started; `loadSound` SHALL stay reported as not implemented.

### Requirement 13: Mouse, keys and the timeline in real games

**User Story:** As a player of a converted AS1/2 game, I want its buttons and loading screens to work, so that I get past the first screen.

Source: `d8ef56b`, `76b53fa`, `57d9e1b`, `407f6d0`, `b44597f`, `158ff07`, `7f4066e`.

#### Acceptance Criteria

1. THE AVM1_Engine SHALL map the SWF key codes of `keyPress:<code>` to the Flash key codes the Player dispatches; a letter SHALL fire on its key whatever its case (Named_Limit `avm1-keyPress-case`).
2. WHEN the pointer is over several objects, THE Player SHALL hand the AVM1_Engine every object with a shape under the pointer, topmost first, and THE AVM1_Engine SHALL pick the first that is a button or a clip with a button handler; an ActionScript 3 movie SHALL not build the list.
3. THE mouse target SHALL be the outermost enabled button or button-mode clip of the parent chain; a clip with `enabled = false` SHALL be passed over.
4. WHEN a frame has clip actions of its own for a depth, THE AVM1_Engine SHALL start a new instance there (unload the old one, then first frame, new default name, the new clip actions, load), also after a goto straight to that frame.
5. THE AVM1_Runtime SHALL call the Shim's timeline methods through `MovieClip.prototype`, so that a same-named child cannot hide them.
6. WHEN a timeline call written as `targetAction` runs inside `with`, THE AVM1_Runtime SHALL call the method of the first `with` object that has it, and only without one the action of the timeline.
7. `getBytesLoaded()` and `getBytesTotal()` of the root SHALL give the SWF's FileLength; any other clip SHALL still give 1.

### Requirement 14: Text fields

**User Story:** As a player of a game that keeps scores, names and settings in text fields, I want the fields drawn and readable by script, so that the game works.

Source: `c73b04c`, `44cc7d2`, `499b3de`.

#### Acceptance Criteria

1. THE Convert stage SHALL keep each dynamic and input `DefineEditText` (box, initial text as plain text, font size, colour, alignment, VARIABLE name, flags, maxChars, font name) and write it as a Scene_JSON symbol of type `text`; what is not drawn SHALL be a text Named_Limit.
2. THE AVM1_Runtime SHALL find a text field child by instance name after clips and buttons (without case below SWF 7) and SHALL give it `text`, `htmlText` (kept as plain text), `textColor`, `variable`, `length` and the other properties named in commit `44cc7d2`; formats, scrolling, `restrict`, `maxChars`, `autoSize`, border, background and password SHALL be Named_Limits `avm1-textfield:<name>`.
3. WHEN a field has a VARIABLE, THE AVM1_Runtime SHALL bind it as Flash does: an undefined variable is set to the field's text when the field is first seen; after that the field shows the variable's string value; setting `text` writes the variable.
4. WHEN the user presses over an input field, THE Runtime SHALL give it the typing focus; in an AS1/2 movie the topmost input field under the pointer SHALL be taken even under a plain clip; printable characters, Backspace and Enter SHALL go to the end of the text (Named_Limit `text-input-caret`).
5. AFTER each edit, THE AVM1_Runtime SHALL write the field's VARIABLE and run its `onChanged` handler, and a field object SHALL inherit from `_global.TextField.prototype`.

### Requirement 15: Side files, LoadVars and SharedObject

**User Story:** As a user whose game reads text files next to the SWF or saves a profile, I want those to work in the converted project.

Source: `80195d0`, `ead8202`, `bef909a`, `a7c162b`.

#### Acceptance Criteria

1. THE AVM1_Path SHALL copy the Side_Files after Emit, as the AS3 path does, name each child SWF as a `child-swf` gap ("so the converted project cannot load it"), print the `[side-files]` line, and record the copies in the write journal.
2. WHEN at least one side file was copied, THE AVM1_Path SHALL add one `avm1-limit` entry (tag `side-files`) that names the count, the loaders that read them (`LoadVars`, `loadVariables`; Acceptance Criterion 3) and the loaders that do not (`loadMovie`, `MovieClipLoader`, `XML.load`). (Until Task 64 the entry named `loadVariables` and `LoadVars` among the loaders that cannot read them.)
3. `LoadVars.load`, `sendAndLoad` with GET, `loadVariables`, `loadVariablesNum(url, 0)` and `MovieClip.loadVariables` SHALL read only the project's own side files through the Shim's request path, deliver at the start of a later frame step, and decode names and values URL-encoded with `+` as a space; a POST SHALL NOT be sent, and a missing file SHALL be a Named_Limit.
4. `SharedObject.getLocal(name, localPath)` SHALL give one object per name and path, with `data` kept in `localStorage` under `swf-resurrect:so:<path>:<name>`; `flush`, `clear` and `getSize` SHALL work; data SHALL also be written on `pagehide`; without `localStorage` the data SHALL stay in memory (Named_Limit `avm1-sharedobject-memory`); `getRemote` and `connect` SHALL be Named_Limits.

### Requirement 16: Obfuscated AS1/2 files

**User Story:** As a user with an obfuscated AS1/2 game, I want its scripts read as far as FFDec can give them, without losing scripts that read fine before.

Source: `6658390`, `35eda9c`, `752792e`.

#### Acceptance Criteria

1. WHEN a script of an AVM1 file is printed by FFDec with a stack form, THE Unpack stage SHALL export the scripts again with FFDec's deobfuscation into a side folder, and each that comes back without stack forms SHALL replace its plain text; a failed second export SHALL keep the plain scripts; ActionScript 3 files SHALL NOT be touched.
2. IF any deobfuscated script of a file holds `//unpopped`, THEN THE Unpack stage SHALL use none of the deobfuscated texts for that file.
3. THE AVM1_Translator SHALL read names FFDec prints between section signs (`§...§`) as one identifier, with FFDec's backslash escapes undone, and SHALL give scope and member names to the runtime with their own text; only a TypeScript local SHALL take the mangled form.

### Requirement 17: Verify of AS1/2 files

**User Story:** As a user who runs `--verify`, I want an AS1/2 file measured as an AS3 file is, so that the result page shows numbers.

Source: `3e778fb`, `ca60433`, `35de8cc`.

#### Acceptance Criteria

1. WHEN `--verify` is given for an AS1/2 file, THE Pipeline SHALL build the same Verify request as for ActionScript 3 (`verifyRequestOf`, with the AVM1 Translation_Report).
2. THE Replay runner SHALL start a project that has `src/avm1/index.ts` as its `main.ts` does (`registerAvm1Scripts`, the Player, `startAvm1` with the SWF version and Export_Table); a project without that file SHALL take the old code.
3. THE trace lines of one AVM1 `trace` call SHALL be its text split on every `\n`, one trailing `\r` per line removed (`traceCallLines`), so that `trace("")` gives one empty line.
4. THE Verify_Stage SHALL name the known limit `code-drawn-shapes` when a file under `src/avm1/` calls a MovieClip drawing method (not `moveTo`), and SHALL keep one entry when both AS3 and AVM1 drawing are found.

### Requirement 18: Measurement against the Ruffle_Corpus

**User Story:** As the owner, I want the AS1/2 claim to come from a measured number over every Ruffle avm1 test, not a chosen list.

Source: `8b2dc12`, `19649c4`, `9ed8999`, `0cdcfdf`, `0e94b51`, `ddfbec2`, `5c8718d`, `14cb50b`, `e1202e7`, `74bf531`, `2c29909`.

#### Acceptance Criteria

1. THE Scoreboard SHALL run the real Pipeline on each fixture of `test/fixtures/avm1/`, run the built project headless in Node for the frames of `test.toml` with `input.json` replayed, and compare the trace with `output.txt`; every fixture SHALL be asserted on the real AVM1_Runtime.
2. EACH fixture SHALL be copied unchanged from the Ruffle_Corpus with `PROVENANCE.md` (SHA-256, licence MIT OR Apache-2.0).
3. THE Reference_Tests SHALL give `output.txt` line for line with no caught error, and their `scene.json` SHALL be byte-identical to Convert's output with FFDec 26.4.0.
4. THE Corpus_Script SHALL take every Ruffle_Corpus test with `test.swf` and `output.txt`, run each in its own process with a time bound, put each in one class (pass, differs, refused, failed, input, runner-error, timeout), resume from per-test result files, and print the counts, the most common causes and the `test.toml` tags without dropping any test.
5. THE README SHALL state one corpus figure, the number of tests that give their trace exactly, measured by the Corpus_Script.

### Requirement 19: Texts say what the tool does with AS1/2

**User Story:** As a reader of the README, the web page or the steering files, I want them to say that AS1/2 is handled in part, so that I am not told it is refused.

Source: `169354d`, `6e006f3`, `caa1368`, `33ff07a`, `ff00d5b`, `f1c6a20`, `f17f53c`, `e1202e7`.

#### Acceptance Criteria

1. THE web texts SHALL name ActionScript 1 and 2 as handled in part, and an AS1/2 run SHALL say "scripts" where an AS3 run says "classes".
2. `.kiro/steering/product.md` and `tech.md` SHALL say that an AS1/2 file takes the AVM1_Path and that `--verify` runs for it.
3. THE README SHALL have one section for ActionScript 1/2 with one line on its limit.
4. WHEN the verify stage of a run was passed over, THE result page SHALL say "Raised, not measured." and "not run", and SHALL NOT say "It lives.".
5. `docs/outcome.md` SHALL describe the AVM1_Path, its counts and its Named_Limits.
6. THE README's AS1/2 limit line SHALL name what is carried over and what is not as of the latest commit, give the Scoreboard fixture count, and say when the Ruffle_Corpus figure was measured.
