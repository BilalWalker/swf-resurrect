# Design Document

## Overview

This design was written on 2026-12-03, after the work, from the commit history and the code. It describes the ActionScript 1/2 (AVM1) path as it is in the repository on that day. It records the decisions the commits made and the reason each commit gives; where a commit gives no reason, the row says so. Terms are those of `requirements.md`.

An ActionScript 1/2 file has no ABC code; its scripts are AVM1 bytecode in `DoAction`, `DoInitAction`, button and clip-action records. FFDec decompiles them to text. The AVM1_Path reads that text per script, translates each script into one TypeScript function, and runs those functions with a small runtime that sits on the same Player, Shim display objects and Scene_JSON as the ActionScript 3 path.

| Part | Delivers | Main code |
|---|---|---|
| Model and translator | Script_Units, Export_Table, one TypeScript function per unit, Named_Problems and Named_Limits | `src/avm1/model/`, `src/avm1/translate/`, `src/avm1/stage.ts`, `src/avm1/types.ts` |
| Runtime | Scope_Chain, Rt_Helpers, clip objects, AVM1_Engine, `_global` and built-in classes | `template/avm1/` |
| Pipeline wiring | Unpack `acceptAvm1`, the AVM1 branch, Emit of unit files and `src/avm1/index.ts`, the gate, Verify, side files | `src/unpack/unpack.ts`, `src/pipeline/avm1Branch.ts`, `src/pipeline/pipeline.ts`, `src/emit/avm1Files.ts`, `src/emit/planEmit.ts`, `src/translate/typeCheckParallel.ts`, `src/verify/edge/replayRunner.ts`, `src/verify/edge/verifyStage.ts` |
| Measurement | Scoreboard, Reference_Tests, Corpus_Script | `test/e2e/avm1PipelineScoreboard.e2e.test.ts`, `test/unit/avm1Runtime.reference.test.ts`, `scripts/avm1-corpus.ts` |

The commit messages refer to an "AVM1 streams brief" with numbered contract points (1 script model, 2 translator, 3 runtime helpers, 4 pipeline and emit, 6 proof on real input) and to Streams 3 and 4. That brief is not in the repository; only its effects in the code and the commit messages are described here.

## Architecture

```mermaid
flowchart TD
    F[Facts: scriptVersion as1-2 passes] --> U[Unpack with acceptAvm1: swf2xml dump, scripts/, avm1: true]
    U --> D{stack forms in scripts?}
    D -->|yes| DO[second export with FFDec deobfuscation into a side folder; swap clean ones; none if any //unpopped]
    D -->|no| C
    DO --> C[Convert: Scene_JSON, shapes, text fields]
    C --> M[Script_Model: Script_Units + Export_Table]
    M --> T[AVM1_Translator: one function body per unit, or Named_Problems]
    T --> E[Emit: src/avm1/id.ts, src/avm1/index.ts, patched main.ts, template avm1/]
    E --> S[Side_Files copied, child-swf gaps, side-files limit]
    S --> G[Type_Check_Gate in the gate stage; workers at 1000 units or more]
    G --> O[Outcome: units counted as classes]
    G -->|--verify| V[Verify: Timeline_Only frames; Replay starts the project as main.ts does]
```

At run time in the browser:

```mermaid
flowchart LR
    MAIN[main.ts] --> REG[registerAvm1Scripts from src/avm1/index.ts]
    REG --> P[Player built from Scene_JSON]
    P --> START[startAvm1: class and init-clip units, then root frame 1]
    START --> HOOK[Player.setAvm1Hooks: afterFrameStep, pointer, textEdited]
    HOOK --> ENG[AVM1_Engine: compare clips, queue actions, drain queue]
    ENG --> SHIM[Shim display objects through clip Proxies]
```

The Player still advances every timeline (`stepTops`). The AVM1_Engine runs after each frame step through the one hook, compares each clip with what it last saw, and queues unload events, frame scripts, clip events and handler methods (`c69b101`).

## Components and Interfaces

### Script_Model (`src/avm1/model/`)

- `readAvm1Model(workDir, structureDump)` returns `{ units, exports }`; `readAvm1Scripts` returns the units only. `buildAvm1Units(files, dump)` is the pure part (`98346f0`).
- `parseScriptPath(path)` recognises the FFDec 26.4.0 path shapes; a path it does not recognise gives null and the file is left out (`98346f0`).
- `parseAvm1Dump(xmlText)` reads the dump: event records for pairing, and every `ExportAssets` name with its character id in tag order (`a482fda`).
- `buildAvm1Exports(pairs)` groups names by `asciiFold` and keeps a group only when it leads to one id; the rest become conflicts (`a482fda`).
- `avm1TranslateStage(workDir, structureDumpPath, { swfVersion })` in `src/avm1/stage.ts` reads the model, fills `classNames` from every class unit (`7f188d4`), translates each unit, and carries the table and the conflicts.

### AVM1_Translator (`src/avm1/translate/`)

- `translateAvm1Unit(unit, { swfVersion, classNames })` returns `{ ok: true, code, limits }` or `{ ok: false, problems }` (`dab833c`).
- `parse.ts` is a recursive-descent parser over the AS3 tokenizer. It reads FFDec's word operators (`58b5543`), `§§pop()` (`081614a`), section-sign names (`6658390`, `35eda9c`) and FFDec's placeholder for an unreadable script (`33ad3f6`).
- `emit.ts` writes the function body. Free names go through `s`, locals stay TypeScript locals, and the semantic operations go through `rt` (Requirement 4.3, 4.4). Timeline calls without an object go through `rt.targetAction` or `rt.timelineCall` (`b44597f`). Global calls that leave the movie are kept as calls and listed as limits (`OUTSIDE_FUNCTIONS`: `getURL`, `fscommand`, `loadMovie`, `loadMovieNum`, `unloadMovie`, `unloadMovieNum`, `loadVariables`, `loadVariablesNum`, `print` and its kin).
- A very long top-level script is split into named parts (TS2563, `dab833c`).

### Emit (`src/emit/avm1Files.ts`, `src/emit/planEmit.ts`)

- `renderAvm1UnitFile(unit, code)` writes `src/avm1/<id>.ts`; `renderAvm1Index(units, swfVersion, exports, fileLength)` writes `src/avm1/index.ts` with `registerAvm1Scripts()`, `avm1Exports` and the FileLength (`35d3d04`, `a482fda`, `7f4066e`).
- `patchMainForAvm1(main)` inserts the registration before the Player and the `startAvm1` call after it, and throws when an anchor line is missing (`35d3d04`).
- Emit copies the template's `avm1/` only for an AS1/2 project (`35d3d04`).

### Pipeline branch (`src/pipeline/avm1Branch.ts`, `src/pipeline/pipeline.ts`)

- `avm1EmittedUnits`, `avm1Unsupported`, `avm1Loose` and `avm1Report` turn the translation into the inputs Emit, the Unsupported_Feature_List, the gate and the Translation_Report expect (`99ff220`).
- The AVM1 branch does not give Emit the gate; the gate stage after Emit type-checks the project (`0551897`).
- The AVM1 branch copies Side_Files after Emit and writes the `side-files` limit (`80195d0`, `ead8202`).
- With `--verify` it builds the Verify request with `verifyRequestOf` (`3e778fb`).

### Type check (`src/translate/typeCheckGate.ts`, `typeCheckParallel.ts`, `typeCheckWorker.ts`)

- `PARALLEL_MIN_UNITS = 1000`. Workers: `max(1, min(4, floor(cores / 2)))`; below 2 workers the project is checked in one program (`0551897`, `9ad7d40`).
- Each worker builds a program of the runtime and one chunk of `src/avm1/<id>.ts` units (which import only the runtime's types and never each other) and reports syntactic and semantic diagnostics; the main thread checks the rest with global and options diagnostics.

### AVM1_Runtime (`template/avm1/`)

| File | Role | First commit, later changes |
|---|---|---|
| `types.ts` | `Avm1Object`, `Avm1Scope`, `Avm1UnitMeta`, `Avm1UnitFn`, `Avm1Runtime` | `c69b101`; `d423271`, `b44597f`, `7f188d4`, `7a44848` add helpers |
| `registry.ts` | `registerAvm1Script`, `clearAvm1Scripts`, `setAvm1FileLength`, `currentAvm1Engine`, `startAvm1` | `c69b101`; `3fd8709`, `7f4066e`, `76b53fa`, `499b3de` |
| `scope.ts` | Scope_Chain Proxy: `with` objects, timeline clip, `_global`; case folding below SWF 7 | `c69b101`; `2663299`, `2bf525f`, `d423271` |
| `rt.ts` | Rt_Helpers | `c69b101`; `4344979`, `d423271`, `b44597f`, `158ff07`, `7a44848`, `7f188d4`, `af0ffed` |
| `values.ts` | Conversions, `add`, `eq`, `lt`, printing by SWF version | `c69b101`; `599266a`, `58b5543`, `a818aa4`, `82506c0`, `6209737`, `bcb7f86`, `07365a7` |
| `actionQueue.ts` | Three priorities, FIFO, removal rule | `c69b101` |
| `engine.ts` | AVM1_Engine: per-clip records, frame step, gotos, placements, mouse and keys | `c69b101`; `d8ef56b`, `6816e1f`, `76b53fa`, `407f6d0`, `57d9e1b`, `492d71d` |
| `clipObject.ts` | Clip and button Proxies, `MovieClip` and `Button` prototypes, clip global functions | `c69b101`; `2663299`, `21a4645` (runtime side), `be0d721`, `7f4066e`, `b44597f`, `44cc7d2`, `bef909a` |
| `globals.ts` | `_global`: `trace`, timers, `Key`, `Mouse`, `Stage`, `Color`, `Math`, `AsBroadcaster`, `Sound`, constructors, stubs | `c69b101`; `a981ce8`, `52c0b16`, `18ea6ed`, `593bab9`, `492d71d` |
| `propFlags.ts` | `ASSetPropFlags` attributes; host-prototype enumeration | `795be0d`, `af0ffed` |
| `watch.ts` | `Object.watch` and `unwatch` | `e609583` |
| `xml.ts` | `XML` and `XMLNode` | `74bf531`, `c580362`, `ead5738` |
| `geom.ts` | `flash.geom.Point`, `ColorTransform`, `Rectangle`, `Matrix`, the `flash` package object | `36d47c7`, `9934f88`, `7d01178`, `85f53b4` |
| `textField.ts` | Text field objects and VARIABLE binding | `44cc7d2`, `499b3de` |
| `loadVars.ts` | `LoadVars`, `loadVariables`, `loadVariablesNum` over Side_Files | `bef909a` |
| `sharedObject.ts` | `SharedObject.getLocal` over `localStorage` | `a7c162b` |

The Player (`template/runtime/player.ts`) gets `setAvm1Hooks` (`c69b101`); since `76b53fa` it hands the pointer hook every object with a shape under the pointer, topmost first, and since `499b3de` a `textEdited` hook. `template/runtime/textInput.ts` is the typing focus (`499b3de`).

### Verify (`src/verify/`)

- `src/verify/edge/replayRunner.ts` starts a project with `src/avm1/index.ts` as its `main.ts` does and splits trace lines with `traceCallLines` (`3e778fb`, `35de8cc`).
- `src/verify/core/traceFormat.ts` holds `traceCallLines` (`35de8cc`).
- `src/verify/edge/verifyStage.ts` scans `src/avm1/` for MovieClip drawing calls for `code-drawn-shapes` (`ca60433`).

### Measurement

- `test/support/avm1ScoreRunner.ts` runs a built project headless in Node for the frames of `test.toml`, with `input.json` replayed through `planReplay`; it also returns the Named_Limits the runtime recorded (`8b2dc12`, `5c8718d`).
- `scripts/avm1-corpus.ts` runs the Pipeline and that runner over every Ruffle_Corpus test (`5c8718d`, `14cb50b`).

## Data Models

`Avm1ScriptUnit` (`src/avm1/types.ts`):

```ts
{ id: string,
  kind: 'frame' | 'button' | 'clipEvent' | 'class' | 'initClip',
  owner: { type: 'root' } | { type: 'sprite', characterId } | { type: 'button', characterId }
       | { type: 'placement', parent: 'root' | number, frame, depth },
  frame: number | null, events: string[], className: string | null,
  sourcePath: string, source: string }
```

`Avm1TranslateResult`: `{ ok: true, code, limits: Avm1Limit[] } | { ok: false, problems: Avm1Problem[] }`, where both item types are `{ construct, line, text }`.

`Avm1UnitMeta` (`template/avm1/types.ts`) is the unit without its source; `Avm1UnitFn` is `(self, s, rt) => void`.

Rt_Helpers (`Avm1Runtime`), by name: `set`, `del`, `typeOf`, `instanceOf`, `cast`, `construct`, `keys`, `withScope`, `tellTarget`, `evalPath`, `setPath`, `targetAction`, `timelineCall`, `callPath`, `add`, `strictEq`, `eq`, `lt`, `toNumber`, `toString`, `toBoolean`, `fn`, `extends`, `implements`. The first set came with `c69b101`; `tellTarget` (`4d1e5c7`), `strictEq` (`72c9ce8`), `evalPath`, `setPath`, `targetAction` (`d423271`), `timelineCall` (`b44597f`), `cast` (`7f188d4`) and `callPath` (`7a44848`) were added later.

`src/avm1/index.ts` of an Emitted_Project: imports of each unit, `registerAvm1Scripts()` that calls `registerAvm1Script(meta, fn)` per unit, `export const avm1Exports` (name to character id, sorted by name), and the FileLength set through `setAvm1FileLength`.

Named_Limit ids that the commits name: translator side `avm1-limit` entries (tags such as `ExportAssets`, `side-files`, and constructs such as `empty-stack-pop`); runtime side `avm1-unsupported:<name>`, `avm1-swf6-object-case`, `avm1-keyPress-case`, `avm1-swf4-operators`, `avm1-watch-virtual`, `avm1-sound-silent`, `avm1-textfield:<name>`, `avm1-sharedobject-memory`, `text-input-caret`, and `avm1-exports-missing` (recorded when no table is passed; `a482fda`).

## Decisions

| # | Decision | Reason given in the commits |
|---|---|---|
| D1 | Each AS1/2 script becomes one TypeScript function `(self, s, rt) => void`, run by a runtime in the template | The contract of the AVM1 brief (`dab833c`); it lets the same type-check gate run (`99ff220`) |
| D2 | The runtime reuses the Player and Shim timelines; the Player gets one additive hook, and with no hook (every AS3 movie) runs as before | `c69b101` |
| D3 | Clip and button objects are Proxies over the Shim display objects | `c69b101` |
| D4 | Anything AVM1 has and the runtime does not do is a stub that records `avm1-unsupported:<name>` | So that a gap is reported by name (`c69b101`) |
| D5 | An untranslated unit is an omitted candidate with one `untranslated-code` gap; translator limits are `avm1-limit` Named_Limits, not gaps | So the existing `nothing-translated` rule applies unchanged (`99ff220`) |
| D6 | Export names that collide without case are left out and listed, not guessed | `a482fda` |
| D7 | Global `duplicateMovieClip`, `removeMovieClip` and `startDrag` are resolved by the runtime at run time, not rewritten by the translator | The rewrite kept the 16384 depth offset, missed run-time path strings and refused slash paths (`21a4645`) |
| D8 | A class unit that throws is taken off `_global` and retried; `rt.implements` throws on a missing interface | A class registered before its superclass or interface must still be defined (`4344979`, `3fd8709`) |
| D9 | Init-clip units run at start, not when the frame that holds their `DoInitAction` is reached | Recorded as a known difference in the `startAvm1` comment; no reason given |
| D10 | Verify measures AS1/2 with the Timeline_Only frames, as for AS3 | The Timeline_Only Player runs no scripts, exactly as FFDec draws the reference frames (`3e778fb`) |
| D11 | The Scoreboard fails when the runtime is missing; no fallback to the test stand-in | "a missing one must fail, not switch to a weaker run" (`9ed8999`) |
| D12 | Translator unit tests type-check against the contract types and a pinned registry facade; the full check stays in the gate | The whole-runtime check hit vitest's 5 s timeout under load; the limit is not raised (`2cb5604`) |
| D13 | The README states one corpus figure; when two runs differ, the lower number is written down | One number goes stale instead of seven (`ff00d5b`); which test moved is not known (`e1202e7`) |
| D14 | Large AVM1 projects are type-checked on worker threads from 1000 units, at most 4; below 2 workers in one program | The gate took 34 s of 40 s on a 5298-unit file; one worker on a 2-vCPU host would be no faster and use more memory (`0551897`, `9ad7d40`) |
| D15 | FFDec deobfuscation is used only for scripts whose plain export holds a stack form, and not at all for a file where any deobfuscated script holds `//unpopped` | Deobfuscation is not neutral on clean code (rewrites `x = x + 1`, moved a loop's tail in bubble-shooter); `//unpopped` drops pushed values and the scripts of one file call each other (`6658390`, `752792e`) |
| D16 | `ifFrameLoaded` always runs its body | A converted project holds every frame from the start (`d423271`) |
| D17 | `§§pop()` is undefined only in a script with no `§§push` | With a push the stack cannot be followed from the decompiled text (`081614a`) |
| D18 | `getBytesLoaded` and `getBytesTotal` of the root give the SWF's FileLength | A converted project is loaded whole before any script runs (`7f4066e`) |
| D19 | `Sound` plays nothing and a started sound completes on the next frame step | Games wait on `onSoundComplete` to go on; whether ending at once is right for a file that waits on music for timing is not verified (`492d71d`) |
| D20 | A property AVM1 code writes on a JavaScript built-in prototype is non-enumerable in JavaScript, enumerable for AVM1 | PixiJS builds shader uniforms with `for..in` and threw on such a property (`af0ffed`) |
| D21 | A LoadVars load is fetched at once and delivered at the start of a later frame step, never inside the script that asked | `bef909a` |
| D22 | SharedObject data lives in `localStorage` under `swf-resurrect:so:<path>:<name>` | Local shared objects are the common way Flash games save (`a7c162b`) |
| D23 | A frame with clip actions of its own for a depth starts a new instance | Clip actions exist only on a PlaceObject that places a new character; Scene_JSON keeps no tag order (`407f6d0`) |
| D24 | The mouse target is the outermost enabled button or button-mode clip; a plain clip or shape over a button passes the click through | Ruffle `mouse_pick_avm1`, read (`76b53fa`, `57d9e1b`) |

Evidence labels. The commits name the Ruffle_Corpus test that shows each Flash rule (for example `execution_order1`..`4` and `clip_events` for the engine order, `as_set_prop_flags_version_swf5`..`9` for the flags). Two rules are labelled weaker in their commits: `addListener` keeping a listener in place is "Ruffle's as_broadcaster.rs as remembered, not re-read" (`a981ce8`), and the key dispatch order (Key listeners, then newest object first) "was not compared with Flash" (`1ee8fb3`).

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system: a formal statement about what the system should do.*

Each property below has a fast-check test in the file named. No property is claimed without one.

### Property 1: Script_Units do not depend on file order

For any order of the exported script files, the Script_Model gives the same units, and the ids are unique without regard to case and safe as file names.

Test: `test/unit/avm1PipelineModel.test.ts` ("gives the same units for any order of the input files", "gives ids that are unique without regard to case and safe as file names").

**Validates: Requirements 2.5**

### Property 2: Export_Table accounts for every name

For any list of export pairs, the table is the same in any order, no folded name is both kept and in a conflict, and every name is accounted for.

Test: `test/unit/avm1PipelineModel.test.ts`.

**Validates: Requirements 3.2, 3.5**

### Property 3: Translation keeps value and effect order

For any generated expression, the translated code run with the test stand-in gives the same value and the same order of side effects as the source.

Test: `test/property/avm1Translate.property.test.ts`.

**Validates: Requirements 4.7**

### Property 4: Free names go through the scope

For any two names `x = y`, the translation reads and writes both through `s` and never as a bare TypeScript name.

Test: `test/property/avm1Translate.property.test.ts`.

**Validates: Requirements 4.3, 4.7**

### Property 5: The translator is total and deterministic

For any text and unit kind, translating twice gives the same result, either a translation or Named_Problems with lines.

Test: `test/property/avm1Translate.property.test.ts`.

**Validates: Requirements 4.1, 4.7**

### Property 6: Number printing and reading

An integer below 1e15 prints as JavaScript prints it; a finite number read back from its string is within 15 significant digits.

Test: `test/property/avm1Runtime.property.test.ts`.

**Validates: Requirements 10.12**

### Property 7: add, eq and lt

Adding two numbers is JavaScript addition and a string side always gives a string; `eq` is symmetric on primitives; `lt` of two numbers is `<` unless one is NaN, then undefined.

Test: `test/property/avm1Runtime.property.test.ts`.

**Validates: Requirements 10.1, 11.14**

### Property 8: Action queue order

Everything queued before a drain runs by priority, first in first out inside a priority; the actions of a removed owner are dropped unless they run when removed.

Test: `test/property/avm1Runtime.property.test.ts`.

**Validates: Requirements 10.4**

### Property 9: XML escaping round trip

Escaped text always reads back as the same text.

Test: `test/unit/avm1Runtime.xml.test.ts`.

**Validates: Requirements 12.1**

### Property 10: ASSetPropFlags set then clear

Setting then clearing every flag leaves an ordinary property.

Test: `test/unit/avm1Runtime.propFlags.test.ts`.

**Validates: Requirements 11.3**

### Property 11: Trace lines give Flash's text

The lines of a whole run of `trace` calls, joined with newlines, give the text Flash writes, for any calls.

Test: `test/unit/traceCallLines.test.ts`.

**Validates: Requirements 17.3**

Example-based only (no property): the parallel gate gives the same errors as one program (`test/unit/typeCheckParallel.test.ts`, Requirement 9.3).

## Error Handling

| Situation | Behaviour |
|---|---|
| File holds ActionScript 3 code, header does not mark it AS3 | refused `actionscript-1-2`, sentence of Requirement 1.6 (`f1c6a20`) |
| Script path of unknown shape | left out; counted in `notConsideredClasses`, gap `classes-not-considered` |
| A unit does not translate | not emitted; omitted candidate; one `untranslated-code` gap entry naming the script and construct |
| Units exist and none translates | refused `nothing-translated` |
| No unit at all | `converted`, 0 of 0 |
| FFDec placeholder "Not decompiled due to ..." | Named_Problem `ffdec-not-decompiled` (`33ad3f6`) |
| Export names collide without case | left out of the table; one `avm1-limit` entry (tag `ExportAssets`) |
| Template `main.ts` lost an anchor line | `patchMainForAvm1` throws |
| Class unit throws at start (superclass or interface later) | taken off `_global`, retried; after the passes, reported per class with `reportCaughtError` |
| Init-clip unit throws | reported once, not retried |
| Uncaught AVM1 `throw` | `Warning: Uncaught exception, <value>` in the trace (`bd9bc6a`) |
| JavaScript Error in a translated script or the runtime | reported to the error sink by site, not written to the trace |
| Name the runtime does not implement | stub records `avm1-unsupported:<name>` |
| Watcher writes its own property again | ends in a JavaScript stack overflow, reported as an error (`e609583`, known gap) |
| Second FFDec export (deobfuscation) fails | plain scripts kept (`6658390`) |
| Any deobfuscated script holds `//unpopped` | plain export kept for the whole file (`752792e`) |
| LoadVars of a file that is not a side file, or a POST | not sent; `onLoad(false)` or `onData(undefined)`; Named_Limit (`bef909a`) |
| No `localStorage` | SharedObject data in memory, Named_Limit `avm1-sharedobject-memory` |
| A later stage fails after side files were copied | the copies are removed through the write journal (`80195d0`) |

## Testing Strategy

| Layer | File | What |
|---|---|---|
| Unit | `test/unit/avm1PipelineModel.test.ts` | Path shapes, record order, dump, Export_Table, Properties 1 and 2 |
| Unit | `test/unit/avm1Translate.test.ts` | Emitted text of each construct; run with the stand-in where behaviour matters; type-checked against the contract types |
| Property | `test/property/avm1Translate.property.test.ts` | Properties 3 to 5 |
| Support | `test/support/avm1StandIn/rt.ts`, `test/support/avm1TypeCheck.ts` | Stand-in rt (ECMAScript semantics, no Player) and the contract-type check |
| Unit | `test/unit/avm1PipelineEmit.test.ts` | Emit plan with and without AVM1, `main.ts` anchors, Export_Table literal, FileLength |
| Unit | `test/unit/avm1Pipeline.test.ts` | Counts, gaps, report, loose units, `nothing-translated`, no-script file, side files and their messages |
| Unit | `test/unit/avm1PipelineVerify.test.ts` | Verify request and stage for AS1/2 |
| Unit | `test/unit/unpackErrors.test.ts` | `acceptAvm1` cases |
| Unit | `test/unit/avm1StackFormDeobfuscate.test.ts` | Swap of deobfuscated scripts, failed export, AS3 untouched, `//unpopped`, section-sign names |
| Unit | `test/unit/avm1Runtime.values.test.ts` | Conversions, printing, SWF 4 rules, octal and hex |
| Unit | `test/unit/avm1Runtime.engine.test.ts` | Engine on synthetic scenes (`test/support/avm1RuntimeScene.ts`): scope, rt, keys, mouse, depths, goto, real-game cases |
| Unit | `test/unit/avm1Runtime.xml.test.ts`, `avm1Runtime.geom.test.ts`, `avm1Runtime.watch.test.ts`, `avm1Runtime.propFlags.test.ts`, `avm1Runtime.hostPrototype.test.ts` | Built-in classes; Properties 9 and 10 |
| Unit | `test/unit/avm1Runtime.textField.test.ts`, `avm1Runtime.loadVars.test.ts`, `avm1Runtime.sharedObject.test.ts` | Text fields, LoadVars, SharedObject |
| Property | `test/property/avm1Runtime.property.test.ts` | Properties 6 to 8 |
| Reference | `test/unit/avm1Runtime.reference.test.ts`, `test/unit/avm1Runtime.fixtures.test.ts`, `test/support/avm1RuntimeHarness.ts` | 21 Reference_Tests (`test/fixtures/avm1Runtime/`) and their PROVENANCE |
| E2E | `test/e2e/avm1RuntimeScenes.e2e.test.ts` | Each Reference_Test `scene.json` regenerated with FFDec 26.4.0 and Convert, byte-identical |
| E2E | `test/e2e/avm1Translate.e2e.test.ts` | Model and translator on real FFDec output of the fixtures |
| E2E | `test/e2e/avm1PipelineScoreboard.e2e.test.ts` | Scoreboard, every fixture asserted (`test/support/avm1ScoreRunner.ts`) |
| E2E | `test/e2e/verifyAvm1.e2e.test.ts` | `goto_frame` with real FFDec and Chromium: frames compared, trace with and without reference folder |
| Unit | `test/unit/traceCallLines.test.ts`, `test/unit/verifyCodeDrawn.test.ts`, `test/unit/typeCheckParallel.test.ts` | Trace lines (Property 11), code-drawn scan, parallel gate |
| Unit | `test/unit/convertEditText.test.ts`, `test/unit/textField.test.ts` | Text field conversion and drawing |
| Unit | `test/unit/unwrap.test.ts`, `test/unit/unwrapPipeline.test.ts` | AS1/2 payload unwrapped |
| Web | `test/web/outcomeText.test.ts`, `test/web/measuredText.test.ts`, `test/web/outcomes.e2e.test.ts` | Texts of AS1/2 runs; a refused AS1/2 file |
| Script | `scripts/avm1-corpus.ts` | Whole Ruffle_Corpus count, run by hand, not in the suite |

Local_Games were played by hand in headless Chromium; those checks are in the commit messages only and are not repeatable from the repository.

## Known limits

Each is stated as not done or not covered in the commit named.

| Limit | Commit |
|---|---|
| Init-clip units run at start, not at their frame | `registry.ts` comment |
| Flash's own case table for SWF 6 names (`swf6_case_insensitive`), and case of plain objects | `2663299` |
| Key events: letter case and Shift not known (`avm1-keyPress-case`); key order not compared with Flash | `d8ef56b`, `1ee8fb3` |
| `default_names` Reference_Test not added (default names after dropped edit texts differ) | `0e94b51` |
| Integer keys enumerate first in JavaScript (`array_enumerate`) | `c580362` |
| Explicit `arr.join()` and `arr.toString()` use JavaScript's join (holes print as ""); `matrix` differs in five lines for that reason | `6209737`, `85f53b4` |
| `as_set_prop_flags_version_swf5`: FFDec's text reads registers in the wrong order | `795be0d` |
| `delete2`: deletes through path strings the scope does not resolve | `fc8c296` |
| `this_swf5`: in SWF 5 `this` is undefined inside a function | `2bf525f` |
| `tell_target`: FFDec's nested SetTarget blocks; a removed target clip (`removed_base_clip_tell_target`) | `4d1e5c7` |
| `ASnative(200, 50)` not implemented (`math_swf6/7/8`) | `52c0b16` |
| `equals2_swf5`: two boxed numbers of one value are equal in SWF 5 | `7585d22` |
| `watch_recursion_*` overflow; watching an `addProperty` property (`avm1-watch-virtual`) | `e609583` |
| `ColorTransform` is a value object only, not tied to a clip | `9934f88` |
| XML loading and `XMLSocket` | `74bf531` |
| `getBytesTotal` of clips other than the root gives 1 | `7f4066e` |
| Sound plays nothing; `loadSound` not implemented | `492d71d` |
| Text field formats, scrolling, `restrict`, `maxChars`, `autoSize`, border, background, password; typing only at the end, no selection, IME or on-screen keyboard | `44cc7d2`, `499b3de` |
| LoadVars `send`, POST, levels other than `_level0` | `bef909a` |
| SharedObject `getRemote` and `connect` | `a7c162b` |
| `§§` forms in a script with a `§§push`; `super(...)` outside a constructor; `super` in a static method | `081614a`, `c34d887` |
| `gunblood`: FFDec's deobfuscated text drops pushed values (`//unpopped`), so the plain export is kept and 106 of 251 scripts translate | `35eda9c`, `752792e` |
| A real wrapper around an AS1/2 movie through FFDec not tried; Export_Table conflict path tested with injected data only | `2f2f363`, `a482fda` |

## Findings while writing this spec

These were seen in the code on 2026-12-03 while writing. They were not tasks of this spec when it was written; W1 and W2 are fixed by Task 63, W3 and W4 by Task 64.

| # | Finding | Where |
|---|---|---|
| W1 | The README's AS1/2 limit line still names `tellTarget`, `eval` of a computed path, text fields, sound, `XML` and the `flash.*` classes as not carried over, and the side-files bullet says `LoadVars` is not carried over; commits `4d1e5c7`, `d423271`, `44cc7d2`, `492d71d`, `74bf531`, `36d47c7`..`85f53b4` and `bef909a` carried them over in part | `README.md`, section "Newer: ActionScript 1/2, wrappers, several files" |
| W2 | The README says "the thirteen in `test/fixtures/avm1/`"; the Scoreboard lists 16 since `74bf531` | `README.md`, `test/e2e/avm1PipelineScoreboard.e2e.test.ts` |
| W3 | The `side-files` limit message says the scripts cannot load side files (`loadVariables`, `LoadVars`); since `bef909a` they can read them | `src/sidefiles/sidePaths.ts` |
| W4 | The translator still lists `loadVariables` and `loadVariablesNum` among the calls that leave the movie (an `avm1-limit`), while the runtime reads side files for them since `bef909a` | `OUTSIDE_FUNCTIONS` in `src/avm1/translate/emit.ts` |
| W5 | The 186 figure was measured on 2026-12-02 (`e1202e7`), before the real-game fixes of the same and the next day; no later corpus run is recorded | `e1202e7` |
