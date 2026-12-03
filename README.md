# SWF Resurrect

Flash Player reached its end of life on 31 December 2020. Its files did not have to.

SWF Resurrect takes a compiled Flash file (`.swf`, ActionScript 3) and gives back a
**readable TypeScript + Vite + PixiJS project** that runs in any modern browser, together
with a **fidelity report** that measures how closely the result matches the original, frame by
frame and trace line by trace line.

An emulator such as Ruffle plays a sealed file. A decompiler such as JPEXS FFDec exports the
pieces. SWF Resurrect produces a project you can open, read, change and build, and tells you
honestly what it could not carry over.

Built for [Kiroween 2026](https://kiroween.devpost.com/), Resurrection category.

![The result page: the original SWF playing in Ruffle next to the converted TypeScript build, with the match score, the translated classes and what was left out](docs/media/result.png)

The original (left, played by Ruffle) and the converted project (right) run side by side, so
you can click both and compare. Another sample, a game with bitmaps, original left and
converted right:

![The spacer sample: the title screen of the original and of the converted build, looking the same](docs/media/side-by-side.png)

The page is the web app in this repository:

![The landing page of the web app: drop a .swf or pick a sample](docs/media/landing.png)

## What you get

```
my-game.swf  ->  out/my-game/
                   src/            your classes, translated to TypeScript, same names and packages
                   shim/           a small Flash API layer (DisplayObject, Sprite, MovieClip, events, ...)
                   runtime/        timeline player on PixiJS
                   assets/         shapes, bitmaps and scene data
                   translation-report.json    every class: clean, loose, unsupported, omitted, and why
                   unsupported-features.json  everything that was not carried over, by name
                   fidelity-report.html       the proof: reference frame, our frame, difference, scores
```

Two scores, both measured, never estimated:

- **Overall match**: sampled frames of the output, rendered in headless Chromium, compared
  pixel by pixel with reference frames of the original SWF.
- **Trace score**: a recorded input session is replayed on the output and its `trace()` lines are
  compared with the original's recorded output.

A score below 100 always comes with the named cause. Nothing is drawn or translated
"approximately" without the report saying so.

## It is code again, so change it

The point of a project instead of a player is that you can edit it. This is a class from the
converted `entity_game` sample, as the tool wrote it (`src/engine/Physics.ts`):

```ts
export class Physics {
  public declare entity: Entity | null;
  public drag: number = 1;
  public velocityX: number = 0;
  public velocityY: number = 0;

  public update(): void {
    this.entity.body.x += this.velocityX;
    this.entity.body.y += this.velocityY;
    this.velocityX *= this.drag;
    this.velocityY *= this.drag;
  }

  public thrust(param1: number): void {
    this.velocityX += Math.sin(-this.entity.body.angle) * param1;
    this.velocityY += Math.cos(-this.entity.body.angle) * param1;
  }
}
```

Same class names, same packages, same members as the ActionScript. Run `npm run dev` in the
project, change `drag` in the ship's class from `0.9` to `0.99`, save, and the ship glides
further in the browser at once. Local names such as `param1` come from the compiled file,
which does not keep them.

## How it works

```
.swf
 -> Unpack      FFDec (separate process): structure dump, shapes, decompiled AS3
 -> Convert     timeline -> scene JSON, shapes -> draw data, text, bitmaps, masks
 -> Translate   AS3 -> TypeScript, deterministic (tokenizer, scanner, rewriter); no LLM in the loop
                (ActionScript 1/2: each script -> a TypeScript function run by template/avm1/)
 -> Emit        a Vite + PixiJS project from template/ plus the translated classes
 -> Type check  the emitted project is type checked; each class is clean, loose or left out
 -> Verify      reference frames vs Chromium frames, input replay vs recorded trace
```

The translation is deterministic: the same SWF gives byte-identical output on every run.

## Run it

Requirements:

- Node.js 24 or newer, then `npm ci`
- Java 17 or newer
- [JPEXS Free Flash Decompiler](https://github.com/jindrapetrik/jpexs-decompiler) 26.4.0:
  download `ffdec_26.4.0.zip` from its releases page and unzip it to `tools/ffdec/`
  (so that `tools/ffdec/ffdec-cli.jar` exists). It is not bundled; see Licences.
- For `--verify`: Chromium for Playwright, `npx playwright install chromium`

Command line:

```
npm run pipeline -- samples/clickgoto/test.swf out/clickgoto --verify
cd out/clickgoto && npm install && npm run dev
```

Options: `--force`, `--work-dir <dir>`, `--keep-work`, `--ffdec <jar>`, `--handwritten <dir>`,
`--verify`, `--verify-frames <n>`, `--side-files <dir>` (the files the game loads next to its SWF,
copied into the project's `public/files/`; see [docs/outcome.md](docs/outcome.md), "Side files").

Web app (drop a file, watch the stages, compare original and result side by side, read the
report, browse the generated code, download the project):

```
npm run web        # http://127.0.0.1:5180
```

See [web/README.md](web/README.md).

Container (everything above in one image, samples converted at build time, port 7860):

```
docker build -t swf-resurrect .
docker run --rm -p 7860:7860 swf-resurrect
```

Hosting options and deploy steps: [docs/hosting.md](docs/hosting.md).

Tests:

```
npm run typecheck && npm run typecheck:template && npm run typecheck:web
npm test -- --run
```

## What is supported today

Works: the display list and timelines, linked classes, frame scripts, mouse and keyboard
input with Flash's target rules, simple buttons, shapes with solid, gradient and bitmap fills,
strokes, masks, static text, colour transforms, the drawing API (`graphics`) on sprites and
shapes, `Timer`, `Dictionary`, packages and interfaces, class members resolved without `this`.
Two small open-source games among the samples (`entity_game`, `spacer`) convert and play.

In part: dynamic text fields (one line, in a browser font, so glyph widths differ from
Flash), filters (stored, not drawn), and the sound and storage classes (calls are accepted and
reported, nothing is played or stored).

Not yet: morph shapes, blend modes other than multiply, screen and add, and some language
constructs. Each of these is reported by name when a SWF uses it.

### Newer: ActionScript 1/2, wrappers, several files

- **ActionScript 1 and 2, a first stage.** Each frame script, button action, clip event and
  AS2 class becomes a TypeScript function, run by a small AVM1 runtime in the project
  (`template/avm1/`) over the same display list. Of the 727 Ruffle avm1 tests that have a
  recorded trace, 186 give that trace exactly (`scripts/avm1-corpus.ts` measures it and prints
  the rest of the count, measured on 2026-12-02 before the later fixes); the sixteen in
  `test/fixtures/avm1/` are checked on every test run, and `--verify` compares the frames as
  for ActionScript 3. Carried over since: `tellTarget`, `eval` of a computed path, text fields
  (read, written and typed into), `XML` and `XMLNode`, `SharedObject.getLocal` (saved in the
  browser), and `flash.geom` `Point`, `Rectangle`, `Matrix` and `ColorTransform`. Limit: most
  of the Ruffle tests still run and differ somewhere; sound is silent, `loadMovie`, XML loading
  and the other `flash.*` classes are not carried over, and each is reported by name.
- **Wrapper files.** A loader that carries the real movie as embedded binary data is unwrapped:
  the SWF inside it is converted, and the result says so (rule in
  [docs/outcome.md](docs/outcome.md), "Wrapper files"). Limit: only when the wrapper holds
  exactly one plain SWF that is at least half of the file; otherwise the wrapper alone is converted and
  the result names the SWF inside as a gap.
- **Several files.** A zip upload, or `--side-files <dir>` on the command line, brings the
  game's own files along, and `URLLoader` (text, variables, bytes) and `Loader` (PNG, JPEG,
  GIF) read them for real. Limit: the game's own files only; a request to another host is
  refused and reported, a child SWF loaded with `Loader` is reported by name as a gap, not
  converted, and for an ActionScript 1/2 file the side files are copied into the project and
  child SWFs are named in the same way; its scripts read them with `LoadVars` and
  `loadVariables`, but `loadMovie` and `MovieClipLoader` are not carried over.

The samples under `samples/` each have a `PROVENANCE.md` with their source, licence and
checksum.

## Built with Kiro

The engine was built spec-first in Kiro. Everything Kiro worked from is in the repository:

- `.kiro/specs/`: requirements, design and task lists for each stage of the build
- `.kiro/steering/`: product, tech and structure rules, the git workflow, and a page of
  verified Flash behaviour that loads only when runtime files are in play
- `.kiro/hooks/` with `scripts/hooks/`: three shell-command hooks (blocked git commands,
  regenerated tables and sample checks after a write, commit checks after a task)
- `.kiro/settings/mcp.json` with `mcp/swf-inspector/`: an MCP server that lets the agent look
  inside a SWF in one call, plus the Playwright server for looking at results in a browser
- `.kiro/agents/fidelity-reviewer.md`: a read-only agent that reviews checkpoints
- `test/property/`: property-based tests (fast-check) next to the unit tests

## Licences

- This project: MIT, see [LICENSE](LICENSE), except `handwritten/spacer/`, which is GPL-3.0 because it adapts code from Spacer.
- JPEXS Free Flash Decompiler (FFDec): GPL-3.0. It is called as a separate program, never
  linked or copied, and is not part of this repository. The container image downloads the
  official release unmodified into its own directory; see [THIRD_PARTY.md](THIRD_PARTY.md).
- Ruffle: MIT OR Apache-2.0. The web app uses the Ruffle web player to show the original SWF;
  some samples and their recorded traces come from Ruffle's test suite. See
  [web/THIRD_PARTY.md](web/THIRD_PARTY.md) and `samples/LICENSES/`.
- PixiJS (MIT), Vite (MIT), TypeScript (Apache-2.0), Playwright (Apache-2.0).

"Flash" and "ActionScript" are trademarks of Adobe. This project is not affiliated with Adobe.
