# Outcome and Outcome_File

Every pipeline run ends in exactly one of four outcomes. The run prints one Outcome_Line and writes
`outcome.json` (the Outcome_File, `formatVersion` 1) in the output directory. The file is written to
`outcome.json.tmp-<pid>` and renamed, so a reader never sees a partial file. It is canonical JSON: sorted keys,
two-space indent, one trailing newline. `stages[].durationMs` is the only time-dependent field.

The code is in `src/outcome/` (`outcome.ts`, `outcomeFile.ts`, `exitCode.ts`, `reasons.ts`, `gaps.ts`).

## The four outcomes

| Outcome | Meaning | Reason_Code |
|---|---|---|
| `converted` | A project was emitted with no gap and no type error. | null |
| `converted-with-gaps` | A project was emitted and at least one gap or type error is listed. There is no percentage threshold. | null |
| `refused` | The input is not something the tool converts. No project is emitted. | one of the refusal codes below |
| `failed` | The tool itself broke. The Reference_Id names the log. | `internal-error` |

`reasonCode` is null if and only if the outcome is `converted` or `converted-with-gaps`.

## Reason_Codes

| Code | Sentence |
|---|---|
| `not-swf` | The file is not a SWF. |
| `damaged` | The file could not be read. |
| `actionscript-1-2` | The file holds ActionScript 3 code but its header does not mark it as an ActionScript 3 movie, which is not supported. |
| `encrypted` | The file is encrypted. |
| `too-large` | The file is larger than the size limit. |
| `time-limit` | A stage or the whole run reached its time limit. |
| `nothing-translated` | There are candidate classes and none could be translated. |
| `internal-error` | An internal error stopped the run. |

`encrypted` is defined and tested through `decideOutcome`, but the pipeline does not yet detect an encrypted file in a real run, so no real run ends with it.

`actionscript-1-2` no longer refuses an ActionScript 1 or 2 file (see "ActionScript 1/2 files" below). A new run
ends with it only for a mixed file: one with an ActionScript 3 code tag (so `facts.scriptVersion` is `as3`) whose
header (FileAttributes) does not mark it as ActionScript 3, so FFDec's dump is not ActionScript 3 and the AVM1 path is
not taken for it either. Its sentence says that (Outcome_Files written before the AVM1 path keep the old one, "the
file uses ActionScript 1 or 2, which is not supported"). The `refused` example further down shows such a file.

## Exit codes

| Exit code | Outcome |
|---|---|
| 0 | `converted` |
| 0 | `converted-with-gaps` |
| 1 | `failed` |
| 2 | usage or path error |
| 3 | `refused` |

## Outcome_File fields

| Field | Content |
|---|---|
| `formatVersion` | Always 1. The parser rejects any other version and names it. |
| `outcome` | One of the four outcomes. |
| `reasonCode` | See above. |
| `reason` | One scrubbed line of at most 200 characters: no drive or root path, stack line, environment variable name or FFDec text. |
| `facts` | Header facts read before any stage runs (signature, version, compression, sizes, stage size, frame rate, declared frames, `scriptVersion`, `abcClassCount`, `source`). `null` only if the Facts_Reader did not run. The `source` lines are scrubbed like `reason`. |
| `numbers` | Class and error counts from the Translation_Report. `null` for a refusal before Translate ran. |
| `gaps` | One entry per gap kind: `kind`, `count` and at most 5 `examples`. |
| `limits` | The size, run and stage limits and the stage weights that applied. |
| `stages` | Each stage that ran: `name`, `result` (`ok`, `error`, `skipped`) and `durationMs`. |
| `obfuscated` | Detection result `{ detected, invalidNames, namesScanned, sourceSignals }`, or `null` when detection did not run (a refusal before the scan). `detected` is true when at least 20 % of the multiname names read from the ABC constant pools are not legal identifiers and at least 5 are invalid. The 20 % and the 5 are chosen, not measured against a population (Open_Item O2). A file with no ABC tag, or a pool that could not be read to its end, gives `detected: false` with the counts read. `sourceSignals` is `null` unless the recovered copy was unpacked; then it is the number of classes that still hold `§§push` or `§§pop`. |
| `recovery` | The recovery record, or `null` when no recovery was tried (a file that is not obfuscated never gets one). Fields: `attempted`; `skipped` (`copy-failed`, `not-obfuscated` or `null`); `failedStep` (`copy`, `rename`, `deobfuscate` or `null`); `fallback` (true when the original was translated after a failed recovery); `renamedIdentifiers` (invalid names of the original scan minus invalid names of the renamed copy, clamped at 0, and 0 when the renamed copy cannot be scanned); `deobfuscated`; `candidateClasses` (the Translation_Report candidates); `recoveredClasses` (the translated classes of the recovered copy, 0 after a fallback); `unrecoverableClasses` (Candidate_Classes of the Translation_Report whose source still holds `§§push` or `§§pop`; the same number is `obfuscated.sourceSignals`). See "Recovered runs" below. |
| `referenceId` | Eight hex digits, only for `failed`; otherwise `null`. |
| `embeddedSwfs` | Present only when the converted file holds at least one embedded SWF that was not converted: `{ count, totalBytes, largestBytes }` (sizes in bytes). Absent otherwise; a file without it is valid and means none. See "Wrapper files" below. |
| `unwrapped` | Present only when the uploaded file was a wrapper and the SWF inside it was converted instead: `{ wrapper: { signature, version, sizeBytes }, steps: [{ characterId, signature, version, sizeBytes }] }`, `wrapper` being the uploaded file and `steps` the levels opened, outermost first (the last one is the converted file). `facts` then describe the converted file, not the wrapper. Absent otherwise. See "Wrapper files" below. |

Wrapper files:
- A SWF with a `DefineBinaryData` tag whose data starts with `FWS`, `CWS` or `ZWS` (a loader that holds the real movie) is a wrapper. Only top-level tags count (not tags inside a sprite).
- Unwrap rule (`src/facts/unwrap.ts`). The SWF E inside a file F is converted instead of F when all of these hold: (1) F holds exactly one embedded SWF; with two or more the tool does not guess which one is the movie. (2) E is at least half of F's uncompressed length, so a file with a timeline or code of its own that carries a small SWF as an asset is not unwrapped. (3) E's bytes pass the Facts_Reader with the same limits as an upload (size limit, declared length, a readable body; an ActionScript 1/2 file passes, as an upload does, and is converted on the AVM1 path); a `ZWS` payload is decoded with the in-repo LZMA decoder (`src/facts/lzma.ts`), and the compressed length in its header must also fit inside the payload. A file with no embedded SWF is also a wrapper when it is a MochiCrypt preloader (`src/facts/mochiCrypt.ts`): a `DefineBinaryData` of at least half of F whose data decodes as MochiCrypt does at run time (the last 32 bytes are an RC4 key, the first 131072 bytes before them are XORed with its key stream, and the whole is then a zlib stream) to a SWF E that passes (3); E is converted, and its step gives the binary data's id and E's own signature, version and size. A file with no embedded SWF is also a wrapper when it is apparat's Matryoshka loader: a `DefineBinaryData` of at least half of F in the LZMA-alone format (5 property bytes, an 8-byte known size, the stream) that decodes with the in-repo LZMA decoder (`src/facts/lzma.ts`) to a SWF E that passes (3); E is converted the same way. The rule is applied again to E, at most 3 levels in all. The half and the 3 are chosen, not measured. A refusal of F itself (for example `too-large`) comes first. The size limit of an upload is for F only; a SWF E taken out of a wrapper has its own limit of 64 MiB (`MAX_DECODED_BYTES`, its file length, or its declared length for `CWS` and `ZWS`), because a loader may hold a movie much larger than itself. When the rule finds the movie of a wrapper and it is above that limit, the run is refused `too-large` with the sentence "the SWF inside the wrapper (id N) is X MiB, larger than the 64.0 MiB limit for a SWF taken out of a wrapper". An LZMA-alone payload is judged from its header and first 8 decoded bytes, so it is not decoded whole first. The 64 MiB is chosen, not measured.
- When the rule applies, every stage (recover, unpack, convert, translate, verify) reads E, written to the work directory; the uploaded file is never changed and the web app's original player still plays the uploaded file. The Outcome_File gets `unwrapped`, `facts` are E's, and the `reason` starts (after a recovery prefix, if any) `the SWF inside the wrapper (id 46, 7.0 MiB) was converted; `, or `(ids 46 > 3, ...)` for a wrapper inside a wrapper, with the size of the converted file; this statement is never cut. The wrapper's own timeline and classes (usually a preloader) are not in the project; that is the point of the rule, not a gap. The outcome is then decided on E as for any file, so a clean E ends plain `converted`. The CLI prints `[unwrap] ok (the SWF inside the wrapper is converted: id 46)`.
- When the rule does not apply, the file that is converted (the upload, or the last level opened) keeps its embedded SWFs as a gap: the outcome is `converted-with-gaps`, never plain `converted`, with one gap of kind `embedded-swf`: `count` is the number of embedded SWFs and `examples` (at most 5) hold only id, signature, version and size, for example `id 46: CWS v10, 7349081 bytes`.
- The `reason` starts (after a recovery prefix and an unwrap statement, if any) `the file is a wrapper around another SWF that was not converted (N embedded, X MiB); ` and then gives the usual class counts, so the class count of the wrapper itself is not the lead. When the sentence would pass 200 characters, the gap part is dropped first, then the size, then the wrapper statement (the gap and the field remain). Example field: `"embeddedSwfs": {"count":1,"largestBytes":7349081,"totalBytes":7349081}`.
Side files:
- `--side-files <dir>` names the folder the game's relative URLs resolve against (usually the folder that holds the SWF). Before any stage runs, the CLI lists it without following links (`src/sidefiles/collectSideFiles.ts`) and checks it (`src/sidefiles/sidePaths.ts`); the first broken rule is a usage error (exit 2) that names the file, and nothing is written. Refused: a symbolic link or junction, anything that is not a file or folder, a path that is empty or over 240 characters, deeper than 16 folders, with a control character, a backslash, a colon, one of `<>"|?*`, an empty, `.` or `..` segment, a segment ending in a dot or a space or a Windows device name (`CON`, `NUL`, `COM1`, ...), two names that differ only in letter case, a file and a folder of the same name, more than 1000 files, a file over 20 MiB or more than 100 MiB in all. The limits are chosen, not measured.
- After Emit the files are copied, paths kept, to `public/files/` of the project (`[side-files] ok (N copied, M child SWFs not converted)`); Vite serves them at `files/` next to `index.html`. A file whose size changed since the listing fails the run. After a refusal or failure the copies are removed with the rest of the run's files.
- A file that starts like a SWF (other than the main SWF itself) is a child SWF: it is neither converted nor copied. Each one is an `unsupported-features.json` entry and a gap of kind `child-swf` whose examples are the file paths, so such a run is `converted-with-gaps`.
- In the converted project, `URLLoader` and `Loader` (real classes since Stream 5; `src/translate/flashApiTable.ts` policy `real`) read only these files: a relative URL resolves against `files/` (`template/runtime/localUrl.ts`), and a URL with a scheme or host, a root-relative path, a `..` above `files/` or a backslash is never fetched. At run time these are Named_Limits (seen by the Replay, not counted in the Outcome): `url-refused:<url>` (with a `securityError` event), `url-not-found:<path>`, `url-post-not-sent`, `child-swf:<path>` (a SWF loaded with `Loader`, with an `ioError` event), `urlloader-binary-uint8array`, `loaded-image-not-drawn`.
ActionScript 1/2 files (the AVM1 path):

- `facts.scriptVersion` is `as1-2` (a DoAction or DoInitAction tag and no ABC tag). The Facts stage lets such a file
  through. Unpack then accepts a dump that is not ActionScript 3 (also for a file with no script tag whose dump is not
  ActionScript 3, which was refused `actionscript-1-2` at Unpack before), and the run takes the AVM1 path after
  Convert: the script model reads FFDec's exported scripts, each script (a frame script, a button action, a clip
  event, an AS2 class or `#initclip` code) is one unit, each unit is translated to `src/avm1/<id>.ts`, and
  `src/avm1/index.ts` registers them with the runtime from `src/main.ts`. The type-check gate runs as for AS3.
- The linkage names of the file's `ExportAssets` tags go into `src/avm1/index.ts` as `avm1Exports` (name -> character
  id, sorted by name), which `src/main.ts` passes to `startAvm1` for `attachMovie` and `Object.registerClass`. The
  runtime looks a name up without case for A-Z, so names that are equal that way and lead to two or more characters
  (or one name exported for two characters) are ambiguous: they are left out of the table and listed as one
  `avm1-limit` entry (tag `ExportAssets`) that names them and the character ids.
- The class counts of `numbers` count units: `candidateClasses` is the number of units, `translatedClasses` the units
  that translated (clean, or loose when the gate finds errors in their own file). A unit that does not translate is
  not emitted; it is an omitted candidate (`omittedClasses`, `unsupportedClasses`) and one `untranslated-code` gap
  entry whose example names the script and the first construct that is not translated, for example
  `scripts/frame_1/DoAction.as: tellTarget at line 4; the script is not run`. With more than zero units and none
  translated the run is refused `nothing-translated`, as for AS3; a file with no unit is `converted`, `0 of 0
  classes translated`. `totalClasses` is `facts.abcClassCount`, here the number of exported `.as` files; a file the
  script model does not recognise is counted by `notConsideredClasses` (gap `classes-not-considered`).
- A known difference of a translated script (a call that leaves the movie such as `getURL` or `fscommand`, a clip
  target given as an expression, SWF version 6 or earlier) is an `avm1-limit` entry in `unsupported-features.json`, a
  Named_Limit, not a gap. In `translation-report.json` the classes are the units (`className` is the unit id).
- `--verify` runs as for ActionScript 3: the Timeline_Only frames of the project (drawn with no script run, as FFDec
  draws the original) give Overall_Match, and with a reference folder the Replay starts the project as its
  `src/main.ts` does (scripts registered, then `startAvm1`) and compares the trace, each `trace` call giving its
  text and a newline. An upload has no reference folder, so its trace is `not-compared` (`no-reference-trace`).

Recovered runs:

- An obfuscated file is copied, renamed and deobfuscated by FFDec in the work directory; Unpack, Convert and Translate read the copy and the input file is never changed. The `reason` of such a run starts `obfuscated: names renamed, N of M classes recovered` (N is `recovery.recoveredClasses`, M is `recovery.candidateClasses`); with gaps it continues `; <the usual gap sentence>`. It says the result was recovered and does not claim an improvement: no baseline of the original is measured.
- Each Candidate_Class (a class of the Translation_Report; helper sources that are no candidate are not counted) that still holds `§§push` or `§§pop` after deobfuscation is an `unrecoverable-class` entry in `unsupported-features.json` ("the decompiled source is not readable after deobfuscation") and counts as a gap. A translated recovered copy also lists the Named_Limit `obfuscation-recovered` (class names were rewritten by FFDec and may differ from the original names); a Named_Limit is not a gap.
- After a failed recovery the original is translated (`fallback: true`, `failedStep` names the step) and the reason is the ordinary sentence. Example `recovery` object of a recovered run: `{"attempted":true,"candidateClasses":12,"deobfuscated":true,"failedStep":null,"fallback":false,"recoveredClasses":9,"renamedIdentifiers":41,"skipped":null,"unrecoverableClasses":2}`.

Notes:

- `numbers` is `null` for a refusal before Translate ran, so a reader must not assume the counts exist.
- Class counts (amended at Task 12.3): a class counts as translated when Emit registered it (not omitted) and its emitted file parses, and it is clean, loose or kept with untranslated code. A class whose translated output does not parse (the D5 fallback, marked `parseFailed` in the Translation_Report) never counts: `unparsedClasses` holds those apart. `cleanClasses + looseClasses + untranslatedCodeClasses + unparsedClasses` plus the omitted candidates equals `candidateClasses` (`omittedClasses` also counts an omitted linked class that is not a candidate, so it can be larger), and `translatedClasses` is the first three. `untranslatedCodeClasses` is registered classes with report status `unsupported` that are not loose. `unsupportedClasses` is every candidate with report status `unsupported`, registered or omitted; it overlaps the other fields and is not part of the sum.
- `stubDependentClasses` (robustness task 16.2) is the number of registered classes whose Shim import line names a `stub` class of the Flash_API_Table (`Sound`, `URLLoader`, ...): their type check depends on a stub, and the game sees neutral values from it. It overlaps the class counts above. A pure scan of the translated imports; it does not say the stub was called (the Fidelity_Report lists the stubs the Replay observed).
- `facts.abcClassCount` is the number of exported `.as` files. It can differ by one from the class count of
  `swf_summary` (seen on `redball4`; Open_Item O14).
- Classes considered (robustness Requirement 27, D-E1). `numbers.consideredClasses` is the candidate count (the
  closure of the classes that symbols and imports name; equal to `candidateClasses`). `numbers.totalClasses` is
  `facts.abcClassCount`, or `null` when Facts has none. `numbers.notConsideredClasses` is `totalClasses -
  consideredClasses`, clamped at 0 (a candidate with no `.as` file is not in the total), or `null` when the total
  is `null`. A file with `notConsideredClasses > 0` is `converted-with-gaps`, never `converted`, and has one gap of
  kind `classes-not-considered` whose `count` is that number. The `reason` of a project outcome then says
  `<T> of <N> classes translated (<N> of <M> classes considered)` (M is `totalClasses`); it adds no clause when
  N equals M, when the total is `null` or when it is 0 (a timeline-only file stays `converted`). A refusal or a
  failure has no such clause. Over 200 characters the sentence drops, in this order: the gap part, the wrapper
  size, the `(K with untranslated code)` part, the type-error part, the wrapper statement. The recovery prefix, the
  translated count and the `of <M> classes considered` clause are never cut. An Outcome_File written before this
  field existed has no such numbers and is read as a file that holds no total.- The default run limit is 300 s. The web server passes its own run limit (default 300 s, `SWF_RESURRECT_TIMEOUT_S`)
  to the engine as `--run-limit` and keeps its own kill 30 s above it (300 s + 30 s = 330 s) as a backstop, so the
  engine stops itself and reports `refused time-limit` first. This describes the web server as of branch `wip/ui`
  (commit `eaaf776`: `web/server/options.ts`, `web/server/jobs.ts`), which is merged separately; `web/` on a
  branch without that merge still kills at 180 s. This repository does not edit `web/` (Requirement 6.3).

### Run_Limits

`src/pipeline/limits.ts` resolves each limit as option, then environment variable, then default. A value that is
not a positive integer (text, zero, negative, decimal) is a usage error and exits 2.

| Limit | Option | Variable | Default | Reason |
|---|---|---|---|---|
| Input size | `--max-size <MiB>` | `SWF_RESURRECT_MAX_SIZE_MIB` | 20 MiB | Equals the upload limit of `web/server/upload.ts`, so the CLI and the web app refuse the same files. |
| Run | `--run-limit <seconds>` | `SWF_RESURRECT_RUN_LIMIT_S` | 300 s | Five minutes for the whole run: the stage allowances below add up to 720 s, so the run limit is the tighter bound, and no single allowance (at most 180 s) exceeds it. The web server passes its limit (default 300 s) as `--run-limit` and kills 30 s later as a backstop (branch `wip/ui`, merged separately). |
| Stage base | `--stage-limit <seconds>` | `SWF_RESURRECT_STAGE_LIMIT_S` | 60 s | One unit of stage time. A stage may use the base times its weight. |

Stage weights: `recover` 2, `unpack` 3, `convert` 1, `translate` 1, `emit` 1, `gate` 1, `verify` 3. With the
default base, `unpack` and `verify` get 180 s each, `recover` 120 s and the others 60 s. Unpack and recover start
FFDec (a Java process, slow to start and to decompile large files), and verify renders frames in a browser, so
these three get more than the base. Unpack was 2 until a 4 MB file with 536 classes needed 109 to 158 s of it
(the decompile of every class is about two thirds of the call); it runs its two FFDec calls at once and has 180 s. The limits that applied are written to `limits` in the Outcome_File.

## Examples

One record per outcome, as the writer prints it. `test/unit/outcomeDocs.test.ts` compares each block with the
writer's output.

### converted

```json
{
  "facts": {
    "abcClassCount": 6,
    "compression": "zlib",
    "declaredFrames": 1,
    "declaredLength": 90112,
    "frameRate": 24,
    "scriptVersion": "as3",
    "signature": "CWS",
    "sizeBytes": 48213,
    "source": {
      "ffdec": [],
      "header": []
    },
    "stage": {
      "height": 400,
      "width": 550
    },
    "version": 10
  },
  "formatVersion": 1,
  "gaps": [],
  "limits": {
    "maxSizeMiB": 20,
    "runLimitS": 300,
    "stageLimitS": 60,
    "stageWeights": {
      "convert": 1,
      "emit": 1,
      "gate": 1,
      "recover": 2,
      "translate": 1,
      "unpack": 3,
      "verify": 3
    }
  },
  "numbers": {
    "candidateClasses": 6,
    "cleanClasses": 6,
    "consideredClasses": 6,
    "droppedPlacements": 0,
    "looseClasses": 0,
    "namedLimits": 0,
    "notConsideredClasses": 0,
    "omittedClasses": 0,
    "stubDependentClasses": 0,
    "totalClasses": 6,
    "translatedClasses": 6,
    "typeErrors": 0,
    "unparsedClasses": 0,
    "unsupportedClasses": 0,
    "untranslatedCodeClasses": 0
  },
  "obfuscated": {
    "detected": false,
    "invalidNames": 0,
    "namesScanned": 97,
    "sourceSignals": null
  },
  "outcome": "converted",
  "reason": "6 of 6 classes translated",
  "reasonCode": null,
  "recovery": null,
  "referenceId": null,
  "stages": [
    {
      "durationMs": 120,
      "name": "unpack",
      "result": "ok"
    },
    {
      "durationMs": 120,
      "name": "convert",
      "result": "ok"
    },
    {
      "durationMs": 120,
      "name": "translate",
      "result": "ok"
    },
    {
      "durationMs": 120,
      "name": "emit",
      "result": "ok"
    },
    {
      "durationMs": 120,
      "name": "gate",
      "result": "ok"
    }
  ]
}
```

### converted-with-gaps

```json
{
  "facts": {
    "abcClassCount": 8,
    "compression": "zlib",
    "declaredFrames": 1,
    "declaredLength": 90112,
    "frameRate": 24,
    "scriptVersion": "as3",
    "signature": "CWS",
    "sizeBytes": 48213,
    "source": {
      "ffdec": [],
      "header": []
    },
    "stage": {
      "height": 400,
      "width": 550
    },
    "version": 10
  },
  "formatVersion": 1,
  "gaps": [
    {
      "count": 2,
      "examples": [],
      "kind": "classes-not-considered"
    },
    {
      "count": 2,
      "examples": [
        "Game.as(41): Property 'hitTest' does not exist"
      ],
      "kind": "type-error"
    },
    {
      "count": 1,
      "examples": [
        "Spawner"
      ],
      "kind": "untranslated-class"
    }
  ],
  "limits": {
    "maxSizeMiB": 20,
    "runLimitS": 300,
    "stageLimitS": 60,
    "stageWeights": {
      "convert": 1,
      "emit": 1,
      "gate": 1,
      "recover": 2,
      "translate": 1,
      "unpack": 3,
      "verify": 3
    }
  },
  "numbers": {
    "candidateClasses": 6,
    "cleanClasses": 3,
    "consideredClasses": 6,
    "droppedPlacements": 0,
    "looseClasses": 1,
    "namedLimits": 1,
    "notConsideredClasses": 2,
    "omittedClasses": 1,
    "stubDependentClasses": 1,
    "totalClasses": 8,
    "translatedClasses": 5,
    "typeErrors": 2,
    "unparsedClasses": 0,
    "unsupportedClasses": 1,
    "untranslatedCodeClasses": 1
  },
  "obfuscated": {
    "detected": false,
    "invalidNames": 0,
    "namesScanned": 97,
    "sourceSignals": null
  },
  "outcome": "converted-with-gaps",
  "reason": "5 of 6 classes translated (6 of 8 classes considered) (1 with untranslated code), 2 type errors; most gaps: type-error (2), untranslated-class (1)",
  "reasonCode": null,
  "recovery": null,
  "referenceId": null,
  "stages": [
    {
      "durationMs": 120,
      "name": "unpack",
      "result": "ok"
    },
    {
      "durationMs": 120,
      "name": "convert",
      "result": "ok"
    },
    {
      "durationMs": 120,
      "name": "translate",
      "result": "ok"
    },
    {
      "durationMs": 120,
      "name": "emit",
      "result": "ok"
    },
    {
      "durationMs": 120,
      "name": "gate",
      "result": "ok"
    }
  ]
}
```

### refused

```json
{
  "facts": {
    "abcClassCount": null,
    "compression": "zlib",
    "declaredFrames": 1,
    "declaredLength": 90112,
    "frameRate": 24,
    "scriptVersion": "as3",
    "signature": "CWS",
    "sizeBytes": 48213,
    "source": {
      "ffdec": [],
      "header": []
    },
    "stage": {
      "height": 400,
      "width": 550
    },
    "version": 10
  },
  "formatVersion": 1,
  "gaps": [],
  "limits": {
    "maxSizeMiB": 20,
    "runLimitS": 300,
    "stageLimitS": 60,
    "stageWeights": {
      "convert": 1,
      "emit": 1,
      "gate": 1,
      "recover": 2,
      "translate": 1,
      "unpack": 3,
      "verify": 3
    }
  },
  "numbers": null,
  "obfuscated": null,
  "outcome": "refused",
  "reason": "the file holds ActionScript 3 code but its header does not mark it as an ActionScript 3 movie, which is not supported",
  "reasonCode": "actionscript-1-2",
  "recovery": null,
  "referenceId": null,
  "stages": [
    {
      "durationMs": 120,
      "name": "unpack",
      "result": "error"
    }
  ]
}
```

### failed

```json
{
  "facts": {
    "abcClassCount": 6,
    "compression": "zlib",
    "declaredFrames": 1,
    "declaredLength": 90112,
    "frameRate": 24,
    "scriptVersion": "as3",
    "signature": "CWS",
    "sizeBytes": 48213,
    "source": {
      "ffdec": [],
      "header": []
    },
    "stage": {
      "height": 400,
      "width": 550
    },
    "version": 10
  },
  "formatVersion": 1,
  "gaps": [],
  "limits": {
    "maxSizeMiB": 20,
    "runLimitS": 300,
    "stageLimitS": 60,
    "stageWeights": {
      "convert": 1,
      "emit": 1,
      "gate": 1,
      "recover": 2,
      "translate": 1,
      "unpack": 3,
      "verify": 3
    }
  },
  "numbers": null,
  "obfuscated": {
    "detected": false,
    "invalidNames": 0,
    "namesScanned": 97,
    "sourceSignals": null
  },
  "outcome": "failed",
  "reason": "an internal error stopped the run",
  "reasonCode": "internal-error",
  "recovery": null,
  "referenceId": "3fa9c01e",
  "stages": [
    {
      "durationMs": 120,
      "name": "unpack",
      "result": "ok"
    },
    {
      "durationMs": 120,
      "name": "convert",
      "result": "ok"
    },
    {
      "durationMs": 120,
      "name": "translate",
      "result": "error"
    }
  ]
}
```

## Local files (on request)

The default suite never reads `.work/judge-test/`. To run the local, uncommitted files (empty, text, truncated, redball4) through the CLI, use `npm run test:local-files` (it sets `SWF_RESURRECT_LOCAL_FILES=1` and runs `test/e2e/localFiles.e2e.test.ts`). Every file found is reported with the same fields: Outcome, reason code, exit code, class numbers, gap kinds and counts, and stage durations, written to `.work/robustness-local/summary.md`. A file that is absent is skipped with a message. `redball4` takes about 90 s of CPU, so allow for that.

