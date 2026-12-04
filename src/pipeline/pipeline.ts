// Pipeline glue: unpack -> convert -> translate -> emit -> typeCheck, exit codes, progress output and the
// unsupported-features file. Stages and output are injected so tests need no Java.
import { constants, existsSync } from 'node:fs';
import { access, mkdir, mkdtemp, open, readFile, readdir, rename, rm, rmdir, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import { basename, dirname, join, resolve } from 'node:path';
import { symbolClassNames } from '../../template/runtime/scene';
import type { ConvertedArtifact } from '../convert/writeConverted';
import { omissionMessage } from '../emit/classOmissions';
import type { BundlerCheckData, ClassOmission, LooseClass } from '../emit/classOmissions';
import type { ClassPathEntry } from '../emit/classPaths';
import type { EmitOptions, EmitResult } from '../emit/emit';
import type { UnpackInput, UnpackResult } from '../unpack/unpack';
import { readFacts } from '../facts/readFacts';
import { MAX_DECODED_BYTES, unwrapEmbedded } from '../facts/unwrap';
import { embeddedSwfExample, summariseEmbeddedSwfs } from '../facts/embeddedSwf';
import type { EmbeddedSwf } from '../facts/embeddedSwf';
import { scanAbcNames } from '../facts/abcNames';
import type { TagRange } from '../facts/swfBody';
import { obfuscationVerdict } from '../recover/detect';
import { classNameOfScript, hasSourceSignal, obfuscationRecoveredEntry, renamedIdentifiers, unrecoverableEntries } from '../recover/record';
import { classifyError } from '../outcome/classifyError';
import { summariseGaps } from '../outcome/gaps';
import { decideOutcome, notConsideredOf } from '../outcome/outcome';
import type { ClassifiedFailure, Facts, Outcome, OutcomeLimits, OutcomeNumbers, OutcomeRecord, ReasonCode, RecoveryRecord, StageRecord, UnwrappedSwf } from '../outcome/outcome';
import { writeOutcomeFile } from '../outcome/outcomeFile';
import { reasonSentence } from '../outcome/reasons';
import { failedReason, referenceIdFromDigest, referenceIdInput } from '../outcome/referenceId';
import { childNamesByClass } from '../translate/planTranslate';
import type { TranslateArtifact, TranslatedClass } from '../translate/planTranslate';
import { buildReport, classStatus, flashApiGapProblems, serialiseReport, untranslatedCodeEntries } from '../translate/report';
import type { TranslationProblem, TranslationReport } from '../translate/report';
import { countStubDependents } from '../translate/stubDependents';
import type { GateResult } from '../translate/typeCheckGate';
import type { VerifyRequest, VerifySummary } from '../verify/edge/verifyStage';
import { PipelineError } from './errors';
import { killAll } from './processTree';
import { planCleanup } from './cleanup';
import type { CleanupPlan } from './cleanup';
import { createGuard, RunAbortedError, TimeLimitError } from './guard';
import type { RecoverInput, RecoverResult } from '../recover/recover';
import type { Clock, RunGuard } from './guard';
import { defaultLimits, stageAllowanceS } from './limits';
import { realClock } from './realClock';
import type { PipelineStage } from './errors';
import { classifyOverrides } from './handwrittenSet';
import type { HandwrittenEntry, HandwrittenReportEntry } from './handwrittenSet';
import { serialiseUnsupported } from './unsupported';
import { copySideFiles } from '../sidefiles/collectSideFiles';
import type { SideFiles } from '../sidefiles/collectSideFiles';
import { avm1SideFilesLimit, childSwfEntries } from '../sidefiles/sidePaths';
import type { UnsupportedFeatureEntry } from './unsupported';
import { avm1TranslateStage } from '../avm1/stage';
import type { Avm1Translation } from '../avm1/stage';
import { avm1EmittedUnits, avm1Report, avm1Unsupported } from './avm1Branch';

export type { VerifyRequest, VerifySummary };

/**
 * Counts of the Translation_Report (D-A3). Amended at Task 12.3, owner decision, condition 1: a Candidate_Class is translated when
 * Emit registered it (not omitted) AND its emitted file parses (not the D5 fallback, `parseFailed`) and it is clean, loose, an applied override, or kept
 * with untranslated code (status `unsupported`, not loose). An omitted class (missing-source, syntax-error,
 * bundler-parse or any other omission) never counts, so a run whose candidates are all omitted has translatedClasses 0
 * and is refused `nothing-translated`.
 *
 * clean + loose + untranslatedCode + unparsed + (omitted candidates) = candidates; omittedClasses also counts an omitted linked class
 * that is no candidate; translatedClasses = clean + loose + untranslatedCode.
 */
export function numbersOf(report: TranslationReport, droppedPlacements: number, stubDependentClasses = 0, totalClasses: number | null = null): OutcomeNumbers {
  const unparsed = report.classes.filter((c) => !c.omitted && c.parseFailed === true);
  const kept = report.classes.filter((c) => !c.omitted && c.parseFailed !== true);
  const untranslatedCode = kept.filter((c) => c.status === 'unsupported' && !c.loose);
  const cleanClasses = kept.filter((c) => c.status === 'clean' && !c.loose).length;
  const looseClasses = kept.filter((c) => c.status === 'loose' || c.loose).length;
  return {
    candidateClasses: report.classes.length,
    translatedClasses: cleanClasses + looseClasses + untranslatedCode.length,
    cleanClasses,
    looseClasses,
    untranslatedCodeClasses: untranslatedCode.length,
    unparsedClasses: unparsed.length,
    unsupportedClasses: report.classes.filter((c) => c.status === 'unsupported').length,
    omittedClasses: report.omittedClasses.length,
    typeErrors: report.classes.reduce((n, c) => n + c.typeErrors.length, 0) + report.otherErrors.length,
    droppedPlacements,
    namedLimits: 0,
    stubDependentClasses,
    consideredClasses: report.classes.length,
    totalClasses,
    notConsideredClasses: notConsideredOf(report.classes.length, totalClasses),
  };
}
/** A refusal found by the Facts stage; no FFDec process has started. */
class FactsRefusedError extends Error {
  constructor(
    readonly reasonCode: ReasonCode,
    readonly reason?: string,
  ) {
    super(`input refused: ${reasonCode}`);
  }
}

/** Edge wrapper of zlib for the Facts_Reader. */
function nodeInflate(data: Uint8Array, maxOutputLength: number): Uint8Array {
  return new Uint8Array(inflateSync(data, { maxOutputLength: Math.max(1, maxOutputLength) }));
}

/** Reads the file and the Facts. A too-large file is judged from its size and 8 header bytes, never read whole. */
export interface FactsRead {
  facts: Facts | null;
  refusal: ReasonCode | null;
  /** The sentence of a refusal when the reason code's own sentence would mislead (a wrapper's movie above its limit). */
  reason?: string;
  /** The decompressed body and the ABC tag ranges, only when the Facts were read without refusal. */
  body?: Uint8Array;
  abcRanges?: TagRange[];
  embeddedSwfs?: EmbeddedSwf[];
  /** Set when the SWF inside a wrapper is converted instead of the input file. */
  unwrapped?: { record: UnwrappedSwf; bytes: Uint8Array };
}

/**
 * The Facts stage of a run: pure apart from reading the file, and no FFDec process. Exported so the web server can
 * tell a refusal that the Facts alone decide before it starts a pipeline process.
 */
export async function factsStage(swfPath: string, maxInputBytes: number): Promise<FactsRead> {
  const size = (await stat(swfPath)).size;
  let bytes: Uint8Array;
  if (size > maxInputBytes) {
    const fh = await open(swfPath, 'r');
    try {
      const buf = new Uint8Array(8);
      const { bytesRead } = await fh.read(buf, 0, 8, 0);
      bytes = buf.subarray(0, bytesRead);
    } finally {
      await fh.close();
    }
    const r = readFacts(bytes, { maxSizeBytes: bytes.length - 1 }, nodeInflate);
    if (r.ok) return { facts: null, refusal: 'too-large' };
    if (r.facts !== null) r.facts.sizeBytes = size;
    return { facts: r.facts, refusal: r.reasonCode };
  }
  bytes = new Uint8Array(await readFile(swfPath));
  const r = readFacts(bytes, { maxSizeBytes: maxInputBytes }, nodeInflate);
  if (!r.ok) return { facts: r.facts, refusal: r.reasonCode };
  // Unwrap rule (src/facts/unwrap.ts): the Facts, body and embedded list below are those of the file that is converted.
  // The upload limit is for the uploaded file; a SWF taken out of a wrapper has its own limit (MAX_DECODED_BYTES).
  const u = unwrapEmbedded(bytes, r, { maxSizeBytes: MAX_DECODED_BYTES }, nodeInflate);
  if (u.tooLarge !== undefined) {
    const mib = (n: number) => (n / (1024 * 1024)).toFixed(1);
    const reason =
      `the SWF inside the wrapper (id ${u.tooLarge.characterId}) is ${mib(u.tooLarge.sizeBytes)} MiB, ` +
      `larger than the ${mib(MAX_DECODED_BYTES)} MiB limit for a SWF taken out of a wrapper`;
    return { facts: u.read.facts, refusal: 'too-large', reason };
  }
  const unwrapped = u.steps.length === 0 ? undefined : {
    record: { wrapper: { signature: r.facts.signature, version: r.facts.version, sizeBytes: r.facts.sizeBytes }, steps: u.steps },
    bytes: u.bytes,
  };
  return { facts: u.read.facts, refusal: null, body: u.read.body, abcRanges: u.read.abcRanges, embeddedSwfs: u.read.embeddedSwfs, unwrapped };
}

/** invalidNames of the pure scan over a file on disk; null when it cannot be read, parsed or scanned (never throws). */
async function invalidNamesOf(path: string): Promise<number | null> {
  try {
    const bytes = new Uint8Array(await readFile(path));
    const r = readFacts(bytes, { maxSizeBytes: Number.MAX_SAFE_INTEGER }, nodeInflate);
    if (!r.ok) return null;
    return scanAbcNames(r.body, r.abcRanges).invalidNames;
  } catch {
    return null;
  }
}

/** Qualified names of the exported classes whose source still holds a `Â§Â§push` or `Â§Â§pop` token. */
async function classesWithSourceSignals(scriptsDir: unknown): Promise<string[]> {
  if (typeof scriptsDir !== 'string') return [];
  try {
    const out: string[] = [];
    for (const rel of await readdir(scriptsDir, { recursive: true })) {
      const name = classNameOfScript(rel);
      if (name === null) continue;
      const text = await readFile(join(scriptsDir, rel), 'utf8').catch(() => '');
      if (hasSourceSignal(text)) out.push(name);
    }
    return out;
  } catch {
    return [];
  }
}

/** Number of `.as` files FFDec exported under scripts/; null when the directory is unknown or unreadable. */
async function countAbcClasses(scriptsDir: unknown): Promise<number | null> {
  if (typeof scriptsDir !== 'string') return null;
  try {
    return (await readdir(scriptsDir, { recursive: true })).filter((n) => n.endsWith('.as')).length;
  } catch {
    return null;
  }
}
/** The Outcome_Line: `Outcome: <outcome> <reasonCode or -> <reason>` (Requirement 2.5). */
export function outcomeLine(o: Outcome): string {
  return `Outcome: ${o.outcome} ${o.reasonCode ?? '-'} ${o.reason}`;
}

export interface PipelineStages {
  unpack(i: UnpackInput): Promise<UnpackResult>;
  convert(u: UnpackResult): Promise<ConvertedArtifact>;
  translate(
    u: UnpackResult,
    a: ConvertedArtifact,
    childNames?: ReadonlyMap<string, ReadonlySet<string>>,
  ): Promise<TranslateArtifact>;
  emit(a: ConvertedArtifact, o: EmitOptions): Promise<EmitResult>;
  typeCheck(outputDir: string, files: readonly string[]): Promise<GateResult>;
  /** In-memory gate injected into Emit (design 19.4). When set and Emit returns its result, 	ypeCheck does not run. */
  gate?(files: ReadonlyMap<string, string>): GateResult;
  /** Bundler_Guard injected into Emit (design 21.4); it rejects when Vite cannot run. */
  guard?(files: ReadonlyMap<string, string>): Promise<ReadonlyMap<string, BundlerCheckData>>;
  verify?(req: VerifyRequest): Promise<VerifySummary>;
  /** Recovery chain on a copy (Task 18). Absent means no recovery is attempted. Never throws for FFDec errors. */
  recover?(i: RecoverInput): Promise<RecoverResult>;
  /** AVM1 translate stage (script model, then translator) for an ActionScript 1/2 file; absent means the real one. */
  avm1Translate?(u: UnpackResult, o: { swfVersion: number }): Promise<Avm1Translation>;
}

export interface PipelineIo {
  out(s: string): void;
  err(s: string): void;
}

export interface PipelineArgs {
  swfPath: string;
  outputDir: string;
  force: boolean;
  /** When set, used as the work directory and never deleted by the pipeline. */
  workDir?: string;
  keepWork: boolean;
  ffdecJarPath: string;
  templateDir: string;
  /** The game's name for the emitted page (`--title`, real-games Requirement 26); absent: the SWF's file name. */
  title?: string;
  handwrittenDir: string | null;
  /** Class names that have a handwritten translation in handwrittenDir. */
  handwrittenClasses: readonly string[];
  /** The Handwritten_Set (handwritten/SET.json); absent means empty, so every applied override is reported as not in the set. */
  handwrittenSet?: readonly HandwrittenEntry[];
  cwd: string;
  homeDir: string;
  /** Set by --verify; frames is K from --verify-frames. */
  verify?: { frames?: number };
  /** Set by --reference-dir; null or absent means <swf dir>/reference when it exists. */
  referenceDir?: string | null;
  /** Run_Limits from resolveLimits; absent means the defaults. */
  limits?: OutcomeLimits;
  /** Clock of the run guard; absent means the real clock. Tests pass a fake. */
  clock?: Clock;
  /** Called once with the run guard as soon as it exists, so a signal handler can call `guard.abort`. */
  onGuard?: (guard: RunGuard) => void;
  /** Checked side files (--side-files): copied into public/files/ after Emit; child SWFs become `child-swf` gaps. */
  sideFiles?: SideFiles;
}

/** Error codes of the Emitter refusals that must leave the output directory untouched (Req 5.8, 5.10). */
const REFUSAL_CODES = new Set(['OUTPUT_DIR_NOT_EMPTY', 'UNSAFE_FORCE_TARGET']);

function messageOf(err: unknown): string {
  if (err instanceof Error) return err.message;
  try {
    return String(err);
  } catch {
    return 'a value that cannot be printed was thrown'; // e.g. an object without a prototype
  }
}

function isRefusal(err: unknown): boolean {
  return err instanceof PipelineError && REFUSAL_CODES.has(err.code);
}

/** Hash of the input file at the edge; an unreadable file gives an empty string, so the id is still derived. */
async function inputSha256(swfPath: string): Promise<string> {
  try {
    return createHash('sha256').update(await readFile(swfPath)).digest('hex');
  } catch {
    return '';
  }
}

/**
 * Derives the Reference_Id (D-A6) and writes the log of a caught error into the output directory: the stack to
 * `failure-<id>.log`, or for an FFDec exit at Unpack the FFDec text to `ffdec-<id>.log` (error name FfdecExitError).
 * Never throws; a log that cannot be written is skipped.
 */
async function writeFailureLogs(err: unknown, stage: string, ffdecExit: boolean, swfPath: string, outputDir: string): Promise<string> {
  const name = ffdecExit ? 'FfdecExitError' : err instanceof Error ? err.name : 'NonError';
  const message = messageOf(err);
  const digest = createHash('sha256').update(referenceIdInput(await inputSha256(swfPath), stage, name, message)).digest('hex');
  const id = referenceIdFromDigest(digest);
  const text = ffdecExit
    ? `${message}\n`
    : `${err instanceof Error && err.stack !== undefined ? err.stack : `${name}: ${message}`}\n`;
  try {
    await mkdir(outputDir, { recursive: true });
    await writeFile(join(outputDir, `${ffdecExit ? 'ffdec' : 'failure'}-${id}.log`), text, 'utf8');
  } catch {
    // The Outcome_Line still carries the id.
  }
  return id;
}

/** Files and directories under dir as posix paths relative to dir; empty when dir does not exist or cannot be read. */
async function listOutputDir(dir: string): Promise<string[]> {
  try {
    return (await readdir(dir, { recursive: true })).map((p) => p.split('\\').join('/'));
  } catch {
    return [];
  }
}

/** Deletes the planned files, then the directories the run created that are now empty (rmdir never removes content). */
async function removePlanned(dir: string, plan: CleanupPlan): Promise<void> {
  for (const f of plan.files) await rm(join(dir, ...f.split('/')), { force: true }).catch(() => undefined);
  for (const d of plan.directories) await rmdir(join(dir, ...d.split('/'))).catch(() => undefined);
}

async function nearestExistingAncestor(path: string): Promise<string | null> {
  let current = resolve(path);
  for (;;) {
    try {
      await access(current);
      return current;
    } catch {
      const parent = dirname(current);
      if (parent === current) return null;
      current = parent;
    }
  }
}

/** Returns an error message, or null when both paths look usable. Creates nothing. */
async function precheck(args: PipelineArgs): Promise<string | null> {
  try {
    await access(args.swfPath, constants.R_OK);
  } catch {
    return `SWF file is missing or not readable: ${args.swfPath}`;
  }
  const out = resolve(args.outputDir);
  const ancestor = await nearestExistingAncestor(out);
  if (ancestor === null) return `Output directory cannot be created: ${out}`;
  try {
    const s = await stat(ancestor);
    if (!s.isDirectory()) {
      return `Output path is not a directory: ${ancestor}`;
    }
    await access(ancestor, constants.W_OK);
  } catch {
    return `Output directory is not writable: ${out}`;
  }
  return null;
}

/** Linked classes (including the root) with neither a translated class nor an override. */
function untranslatedClasses(artifact: ConvertedArtifact, available: ReadonlySet<string>): UnsupportedFeatureEntry[] {
  const entries: UnsupportedFeatureEntry[] = [];
  for (const [key, sym] of Object.entries(artifact.scene.symbols)) {
    if (sym.type !== 'sprite' && sym.type !== 'button') continue;
    for (const className of symbolClassNames(sym)) {
      if (available.has(className)) continue;
      entries.push({
        kind: 'untranslated-class',
        id: Number(key),
        message: `Class ${className} has no translated class or override; a plain MovieClip is used`,
      });
    }
  }
  return entries;
}

function reportOf(
  translated: TranslateArtifact | null,
  overridden: ReadonlySet<string>,
  gate: GateResult | null,
  omissions: readonly ClassOmission[] = [],
  loose: readonly LooseClass[] = [],
  classPaths: readonly ClassPathEntry[] = [],
  problems: readonly TranslationProblem[] = [],
  handwritten: readonly HandwrittenReportEntry[] = [],
): TranslationReport {
  const pathOf = new Map(classPaths.map((p) => [p.className, p.path]));
  return buildReport(
    (translated?.classes ?? []).map((c) => ({
      className: c.className,
      overridden: overridden.has(c.className),
      ...(pathOf.has(c.className) ? { path: pathOf.get(c.className) as string } : {}),
      diagnostics: c.diagnostics,
      ...(c.parseFailed === true ? { parseFailed: true as const } : {}),
    })),
    gate,
    {
      omissions, loose, classPaths, handwritten,
      problems: [
        ...problems,
        ...(translated?.importCycles ?? []).map((c) => importCycleProblem(c.className, c.path)),
        ...flashApiGapProblems(translated?.classes ?? [], overridden),
        ...classCutProblems(translated?.classes ?? []),
      ],
      importCuts: (translated?.classes ?? []).flatMap((c) => (c.cutSites ?? []).map((s) => ({ className: c.className, target: s.target, line: s.line }))),
    },
  );
}

/** The Translation_Report problem of each class the owner decided to cut (real-games Requirement 24.4). */
export function classCutProblems(classes: readonly TranslatedClass[]): TranslationProblem[] {
  return classes.flatMap((c) =>
    c.classCut === undefined ? [] : [{ kind: 'class-cut' as const, className: c.className, message: `${c.classCut.limitId}: ${c.classCut.detail}` }],
  );
}

/** The Translation_Report problem for an import cycle that has no cuttable import (Requirement 37.5). */
function importCycleProblem(className: string, path: readonly string[]): TranslationProblem {
  return { kind: 'import-cycle', message: `${className} extends ${path[0]}, which reaches it through value imports: ${path.join(' -> ')} -> ${className}`, path: className };
}

/** The CLI line for an omitted handwritten override (Requirement 26.13, D40). */
function overrideWarning(p: TranslationProblem): string {
  return `warn [emit]: handwritten override ${p.path ?? ''} does not parse with Vite and is left out of the registry: ${p.message} (line ${p.line ?? 0}, column ${p.column ?? 0})\n`;
}

/** One class-omitted entry per omitted class, next to any untranslated-class entry (decision O7). */
function omissionEntries(omissions: readonly ClassOmission[]): UnsupportedFeatureEntry[] {
  return omissions.map((o) => ({ kind: 'class-omitted', tag: o.className, message: omissionMessage(o) }));
}

/** `src/Foo.ts (2), runtime/x.ts (1)`: error counts per file, sorted by file. */
function errorsPerFile(gate: GateResult): string {
  const counts = new Map<string, number>();
  for (const e of gate.errors) counts.set(e.file, (counts.get(e.file) ?? 0) + 1);
  return [...counts.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([file, n]) => `${file} (${n})`)
    .join(', ');
}

/** The `[verify]` line, then (Trace_Score below 100) the missing and extra counts and one line per input note. */
export function verifyLines(summary: VerifySummary): string[] {
  const pct = (v: number | null): string => (v === null ? 'not-compared' : `${v.toFixed(2)}%`);
  const lines = [
    `[verify] overall match ${pct(summary.overallMatch)}, trace score ${pct(summary.traceScore)} -> ${summary.jsonPath}, ${summary.htmlPath}`,
  ];
  if (summary.traceScore !== null && summary.traceScore < 100) {
    lines.push(`  trace: ${summary.missing} missing, ${summary.extra} extra`);
    for (const n of summary.inputNoteLines) lines.push(`  input note: ${n}`);
  }
  return lines;
}

/**
 * The Verify request of a run, the same for both script paths: the file FFDec renders the reference frames from, the
 * emitted project, its scene, the unsupported list and the Translation_Report, and the sample's reference folder
 * (`<sample>/reference` when it exists, or the one named by --reference-dir).
 */
function verifyRequestOf(
  args: PipelineArgs,
  convertPath: string,
  projectDir: string,
  scene: ConvertedArtifact['scene'],
  unsupported: readonly UnsupportedFeatureEntry[],
  translationReport: VerifyRequest['translationReport'],
  verify: { frames?: number },
): VerifyRequest {
  const swfDir = dirname(resolve(args.swfPath));
  const defaultReferenceDir = join(swfDir, 'reference');
  const referenceDir = args.referenceDir == null ? defaultReferenceDir : resolve(args.referenceDir);
  const req: VerifyRequest = {
    swfPath: convertPath,
    jarPath: args.ffdecJarPath,
    outputDir: projectDir,
    projectDir,
    scene,
    unsupported,
    translationReport,
    sampleName: basename(swfDir),
    referenceDir: args.referenceDir == null && !existsSync(referenceDir) ? null : referenceDir,
  };
  if (verify.frames !== undefined) req.frames = verify.frames;
  return req;
}

/** Runs the three stages. Exit codes: 0 success, 1 stage failure, 2 usage or path error. */
export async function runPipeline(args: PipelineArgs, stages: PipelineStages, io: PipelineIo): Promise<number> {
  const runLimits = args.limits ?? defaultLimits();
  const problem = await precheck(args);
  if (problem !== null) {
    io.err(`error [pipeline]: ${problem}\n`);
    return 2;
  }

  // Listing of the output directory after the precheck and before the first write (cleanup plan input).
  const preExisting = await listOutputDir(resolve(args.outputDir));
  const journal: string[] = []; // every path Emit reports through onWrite, kept even when Emit throws
  let emittedFiles: readonly string[] = [];

  const ownsWorkDir = args.workDir === undefined;
  let workDir: string;
  try {
    if (args.workDir !== undefined) {
      workDir = resolve(args.workDir);
      await mkdir(workDir, { recursive: true });
    } else {
      workDir = await mkdtemp(join(tmpdir(), 'swf-resurrect-'));
    }
  } catch (err) {
    io.err(`error [pipeline]: cannot create work directory: ${messageOf(err)}\n`);
    return 2;
  }

  let stage: PipelineStage = 'unpack';
  let artifact: ConvertedArtifact | null = null;
  let unsupported: UnsupportedFeatureEntry[] = [];
  let exitCode = 0;
  let outputDir = resolve(args.outputDir);
  let failure: unknown = null;
  // The run starts here: the wait for a PIPELINE_SLOTS slot is test-side and never reaches this clock.
  const guard = createGuard({ clock: args.clock ?? realClock, limits: runLimits, killAll });
  args.onGuard?.(guard);
  const stageRecords: StageRecord[] = guard.records;
  let translated: TranslateArtifact | null = null;
  let gate: GateResult | null = null;
  let omissions: ClassOmission[] = [];
  let loose: LooseClass[] = [];
  let classPaths: ClassPathEntry[] = [];
  let problems: TranslationProblem[] = [];
  let handwritten: HandwrittenReportEntry[] = [];
  const overridden = new Set(args.handwrittenClasses);
  let facts: Facts | null = null;
  let embeddedList: EmbeddedSwf[] = [];
  let unwrapped: UnwrappedSwf | null = null;
  let classified: ClassifiedFailure | null = null;
  let referenceId: string | null = null;
  let obfuscated: OutcomeRecord['obfuscated'] = null;
  let recovery: RecoveryRecord | null = null;
  let recoveredPath: string | null = null; // set only when the recovered copy is the file that Unpack reads
  let unrecoverable: UnsupportedFeatureEntry[] = [];
  let avm1: Avm1Translation | null = null; // set on the AVM1 branch (an ActionScript 1/2 file)

  try {
    // Facts stage: no FFDec process starts for a refused input.
    const read = await factsStage(resolve(args.swfPath), runLimits.maxSizeMiB * 1024 * 1024);
    facts = read.facts;
    embeddedList = read.embeddedSwfs ?? [];
    if (read.refusal !== null) throw new FactsRefusedError(read.refusal, read.reason);
    // The file every FFDec stage reads: the input, or the SWF taken out of a wrapper (the input is never changed).
    let convertPath = resolve(args.swfPath);
    if (read.unwrapped !== undefined) {
      unwrapped = read.unwrapped.record;
      convertPath = join(workDir, 'unwrap', 'inner.swf');
      await mkdir(dirname(convertPath), { recursive: true });
      await writeFile(convertPath, read.unwrapped.bytes);
      io.out(`[unwrap] ok (the SWF inside the wrapper is converted: id ${unwrapped.steps.map((s) => s.characterId).join(' > ')})\n`);
    }
    // ABC_Name_Scan and the verdict: after the Facts, before the first FFDec call.
    if (facts !== null && read.body !== undefined && read.abcRanges !== undefined) {
      obfuscated = obfuscationVerdict(scanAbcNames(read.body, read.abcRanges));
    }
    // Recovery (D-B4, D-B5): only for an obfuscated verdict, on a copy; Unpack then runs once, never twice.
    let unpackPath = convertPath;
    if (obfuscated?.detected === true && stages.recover !== undefined) {
      const doRecover = stages.recover;
      const recoverS = stageAllowanceS(guard.limits, 'recover');
      const rec: RecoveryRecord = {
        attempted: true, skipped: null, failedStep: null, fallback: false, renamedIdentifiers: 0,
        deobfuscated: false, candidateClasses: 0, recoveredClasses: 0, unrecoverableClasses: 0,
      };
      recovery = rec;
      let recovered: RecoverResult | null = null;
      try {
        recovered = await guard.runStage('recover', () =>
          doRecover({
            swfPath: convertPath,
            workDir,
            ffdecJarPath: args.ffdecJarPath,
            allowanceMs: recoverS * 1000,
            allowanceLabel: `${recoverS} s stage limit`,
          }),
        );
      } catch (err) {
        // A guard timeout of the recover stage is a recovery failure, like an FFDec timeout (D-B4); the
        // remaining-time check below then decides between the fallback and `refused time-limit`.
        if (!(err instanceof TimeLimitError)) throw err;
      }
      if (recovered !== null && recovered.ok) {
        // Names renamed = invalid names of the original scan minus invalid names of the renamed copy (same pure scan), clamped at 0.
        rec.renamedIdentifiers = renamedIdentifiers(obfuscated.invalidNames, await invalidNamesOf(recovered.renamedPath));
        rec.deobfuscated = true;
        unpackPath = recovered.recoveredPath;
        recoveredPath = recovered.recoveredPath;
        io.out('[recover] ok\n');
      } else {
        rec.fallback = true;
        rec.skipped = recovered?.skipped ?? null;
        rec.failedStep = recovered?.failedStep ?? null;
        io.err('warn [recover]: recovery failed, the original file is unpacked\n');
        const unpackMs = stageAllowanceS(guard.limits, 'unpack') * 1000;
        if (guard.remainingRunMs() < unpackMs) throw new TimeLimitError('unpack', `${guard.limits.runLimitS} s run limit`);
      }
    }
    const unpackS = stageAllowanceS(guard.limits, 'unpack');
    // A file the Facts do not call AS3 may be ActionScript 1/2: Unpack then accepts a dump that is not AS3 (AVM1 path).
    const acceptAvm1 = facts !== null && facts.scriptVersion !== 'as3';
    const unpacked = await guard.runStage('unpack', () =>
      stages.unpack({
        swfPath: unpackPath,
        workDir,
        ffdecJarPath: args.ffdecJarPath,
        allowanceMs: unpackS * 1000,
        allowanceLabel: `${unpackS} s stage limit`,
        ...(acceptAvm1 ? { acceptAvm1: true } : { deobfuscate: true, exportImages: true }),
      }),
    );
    if (facts !== null) {
      facts.abcClassCount = await countAbcClasses((unpacked as Partial<UnpackResult>).scriptsDir);
      if (facts.abcClassCount !== null) facts.source.ffdec = ['abcClassCount'];
    }
    io.out('[unpack] ok\n');
    // D-B7: after Unpack of the recovered copy, a class whose source still holds Â§Â§push or Â§Â§pop is unrecoverable.
    if (recovery !== null && recoveredPath !== null && obfuscated !== null) {
      const names = await classesWithSourceSignals((unpacked as Partial<UnpackResult>).scriptsDir);
      unrecoverable = unrecoverableEntries(names);
      recovery.unrecoverableClasses = unrecoverable.length;
      obfuscated = { ...obfuscated, sourceSignals: unrecoverable.length };
    }

    stage = 'convert';
    artifact = await guard.runStage('convert', () => stages.convert(unpacked));
    unsupported = [...artifact.unsupported, ...untranslatedClasses(artifact, overridden)];
    io.out(`[convert] ok (${artifact.stats.svgWritten} svg written, ${artifact.stats.morphSkipped} morph skipped)\n`);

    stage = 'translate';
    const convertedArtifact = artifact;
    if (unpacked.avm1 === true) {
      // AVM1 branch (contract point 4): model -> translate each unit -> emit src/avm1/ -> the same gate.
      const swfVersion = facts?.version ?? 0;
      const doAvm1 = stages.avm1Translate ?? ((u: UnpackResult, o: { swfVersion: number }) => avm1TranslateStage(u.workDir, u.structureDumpPath, o));
      const t = await guard.runStage('translate', () => doAvm1(unpacked, { swfVersion }));
      avm1 = t;
      const okCount = t.results.filter((r) => r.ok).length;
      io.out(`[translate] ok (${t.units.length} ActionScript 1/2 scripts: ${okCount} translated, ${t.units.length - okCount} not translated)\n`);
      // Button actions are translated on this path, so Convert's "ignored" entry for them no longer holds.
      const withScripts = new Set(t.units.flatMap((u) => (u.owner.type === 'button' ? [u.owner.characterId] : [])));
      unsupported = [
        ...artifact.unsupported.filter((e) => !(e.kind === 'button-avm1-actions' && e.id !== undefined && withScripts.has(e.id))),
        ...avm1Unsupported(t),
      ];
      stage = 'emit';
      const units = avm1EmittedUnits(t);
      const result = await guard.runStage('emit', () => stages.emit(convertedArtifact, {
        outputDir: args.outputDir,
        force: args.force,
        swfPath: resolve(args.swfPath),
        cwd: args.cwd,
        homeDir: args.homeDir,
        templateDir: args.templateDir,
      ...(args.title === undefined ? {} : { title: args.title }),
        ...(args.title === undefined ? {} : { title: args.title }),
        handwrittenDir: null,
        translated: [],
        avm1: { units, swfVersion, exports: t.exports.table, ...(facts?.declaredLength === undefined || facts.declaredLength === null ? {} : { fileLength: facts.declaredLength }) },
        onWrite: (p: string) => { journal.push(p); },
        // No gate here: emit needs it only for the class omissions of ActionScript 3. The project is type-checked in
        // the gate stage below, within that stage's own allowance (a large AVM1 project can take tens of seconds).
      }));
      outputDir = result.outputDir;
      emittedFiles = result.files;
      io.out('[emit] ok\n');
      // Side files as on the ActionScript 3 path: copied into public/files/, each child SWF a named gap.
      if (args.sideFiles !== undefined) {
        const copied = await copySideFiles(args.sideFiles, result.outputDir, (p) => { journal.push(p); });
        unsupported = [...unsupported, ...childSwfEntries(args.sideFiles.plan.childSwfs, true), ...avm1SideFilesLimit(copied.length)];
        io.out(`[side-files] ok (${copied.length} copied, ${args.sideFiles.plan.childSwfs.length} child SWFs not converted)\n`);
      }
      stage = 'pipeline';
      const emitted = result;
      gate = await guard.runStage('gate', async () => emitted.gate ?? (await stages.typeCheck(emitted.outputDir, emitted.files)));
      if (gate.errors.length === 0) io.out('[typecheck] ok (0 errors)\n');
      else io.err(`[typecheck] ${gate.errors.length} errors: ${errorsPerFile(gate)}\n`);
      if (args.verify !== undefined && stages.verify !== undefined) {
        // Verify as for ActionScript 3: Timeline_Only frames against FFDec's, and a Replay when a reference trace exists.
        stage = 'verify';
        const req = verifyRequestOf(args, convertPath, result.outputDir, convertedArtifact.scene, unsupported, avm1Report(t, gate), args.verify);
        const verifyStage = stages.verify;
        const summary = await guard.runStage('verify', () => verifyStage(req));
        for (const line of verifyLines(summary)) io.out(`${line}\n`);
      }
    } else {
    // ActionScript 3 path, unchanged (left at its old indent so the AVM1 branch does not show as a change to it).
    translated = await guard.runStage('translate', () => stages.translate(unpacked, convertedArtifact, childNamesByClass(convertedArtifact.scene)));
    const available = new Set([...overridden, ...translated.classes.map((c) => c.className)]);
    unsupported = [
      ...artifact.unsupported,
      ...untranslatedCodeEntries(translated.classes, overridden),
      ...untranslatedClasses(artifact, available),
    ];
    const counts = { clean: 0, loose: 0, unsupported: 0 };
    for (const c of translated.classes) counts[classStatus(c.diagnostics, 0)]++;
    io.out(
      `[translate] ok (${translated.classes.length} classes: ${counts.clean} clean, ${counts.loose} loose, ${counts.unsupported} unsupported)\n` +
        `  counts taken before the type check; final counts are in translation-report.json\n`,
    );
    for (const p of classCutProblems(translated.classes)) io.err(`warn [translate]: ${p.className} is cut (owner decision) - ${p.message}\n`);

    stage = 'emit';
    const translatedClasses = translated.classes;
    const result = await guard.runStage('emit', () => stages.emit(convertedArtifact, {
      outputDir: args.outputDir,
      force: args.force,
      swfPath: resolve(args.swfPath),
      cwd: args.cwd,
      homeDir: args.homeDir,
      templateDir: args.templateDir,
      ...(args.title === undefined ? {} : { title: args.title }),
      handwrittenDir: args.handwrittenDir,
      translated: translatedClasses,
      onWrite: (p: string) => { journal.push(p); },
      ...(stages.gate === undefined ? {} : { gate: stages.gate }),
      ...(stages.guard === undefined ? {} : { bundlerGuard: stages.guard }),
    }));
    outputDir = result.outputDir;
    emittedFiles = result.files;
    io.out('[emit] ok\n');
    omissions = result.omissions;
    loose = result.loose;
    classPaths = result.classPaths;
    problems = result.problems ?? [];
    for (const p of problems) {
      if (p.kind === 'handwritten-override-unparsable') io.err(overrideWarning(p));
      else io.err(`warn [emit]: the bundler guard could not run, class files are not checked with Vite: ${p.message}\n`);
    }
    // Applied overrides: in the set they are listed with their reason, outside it they are a problem (Requirement 33.3 to 33.5).
    const sorted = classifyOverrides(
      basename(dirname(resolve(args.swfPath))),
      result.overrides ?? [],
      args.handwrittenSet ?? [],
      new Set(translated.classes.map((c) => c.className)),
    );
    handwritten = sorted.listed;
    for (const className of sorted.unlisted) {
      const message = `${className} is a hand-written class that is not in handwritten/SET.json`;
      problems = [...problems, { kind: 'handwritten-not-in-set', path: className, message }];
      io.err(`warn [emit]: ${message}\n`);
    }
    unsupported = [...unsupported, ...omissionEntries(omissions)];
    if (args.sideFiles !== undefined) {
      const copied = await copySideFiles(args.sideFiles, result.outputDir, (p) => { journal.push(p); });
      unsupported = [...unsupported, ...childSwfEntries(args.sideFiles.plan.childSwfs)];
      io.out(`[side-files] ok (${copied.length} copied, ${args.sideFiles.plan.childSwfs.length} child SWFs not converted)
`);
    }

    stage = 'pipeline';
    // The gate Emit ran describes the project on disk; run the separate stage only when Emit had none.
    const emitted = result;
    gate = await guard.runStage('gate', async () => emitted.gate ?? (await stages.typeCheck(emitted.outputDir, emitted.files)));
    if (gate.errors.length === 0) {
      io.out('[typecheck] ok (0 errors)\n');
    } else {
      io.err(`[typecheck] ${gate.errors.length} errors: ${errorsPerFile(gate)}\n`);
    }

    if (args.verify !== undefined && stages.verify !== undefined) {
      stage = 'verify';
      const report = reportOf(translated, overridden, gate, omissions, loose, classPaths, problems, handwritten);
      const req = verifyRequestOf(args, convertPath, result.outputDir, artifact.scene, unsupported, report, args.verify);
      const verifyStage = stages.verify;
      const summary = await guard.runStage('verify', () => verifyStage(req));
      for (const line of verifyLines(summary)) io.out(`${line}\n`);
    }
    } // end of the ActionScript 3 path
  } catch (err) {
    // `throw null` and `throw undefined` must still count as a failure.
    failure = err ?? new Error('null or undefined was thrown');
    const reported = err instanceof PipelineError ? err.stage : stage;
    if (isRefusal(err)) {
      // D-A9: an Emit refusal is a path error, outside the Outcome set.
      exitCode = 2;
      io.err(`error [pipeline]: ${messageOf(err)}\n`);
    } else {
      exitCode = 1;
      if (err instanceof FactsRefusedError) {
        io.err(`error [${reported}]: ${messageOf(err)}\n`);
      } else {
        classified = classifyError(failure, reported);
        const isFfdecExit = classified.kind === 'refused' && classified.reasonCode === 'damaged' && (err as { code?: unknown } | null)?.code === 'FFDEC_EXIT';
        if (err instanceof RunAbortedError) {
          // A stop by signal is not a defect: no failure log and no Reference_Id.
          io.err('error [pipeline]: run stopped by signal\n');
        } else if (classified.kind === 'internal' || isFfdecExit) {
          const id = await writeFailureLogs(failure, reported, isFfdecExit, resolve(args.swfPath), outputDir);
          if (classified.kind === 'internal') {
            referenceId = id;
            io.err(`error [pipeline]: internal error, reference ${id}\n`);
          } else {
            io.err(`error [${reported}]: ${reasonSentence('damaged')}\n`);
          }
        } else if (classified.kind === 'refused' && classified.reasonCode === 'damaged') {
          // Broken frame data and the like: the input's fault, no Failure_Log, no input text on stderr.
          io.err(`error [${reported}]: ${reasonSentence('damaged')}\n`);
        } else {
          io.err(`error [${reported}]: ${messageOf(err)}\n`);
        }
      }
    }
  }

  const finalReport =
    artifact === null
      ? null
      : avm1 !== null
        ? avm1Report(avm1, gate)
        : reportOf(translated, overridden, gate, omissions, loose, classPaths, problems, handwritten);

  // Recovery entries (18.3): Unrecoverable_Classes are gaps; `obfuscation-recovered` is a Named_Limit (an unsupported
  // entry of that kind, like `as3-interface`; not counted by summariseGaps) and is recorded once the recovered copy was translated.
  // The count is per Candidate_Class (Requirement 16.7): a source with the signals that is no candidate (an inner helper, an omitted file) is not a gap.
  if (recoveredPath !== null && recovery !== null && finalReport !== null && unrecoverable.length > 0) {
    const candidates = new Set(finalReport.classes.map((c) => c.className));
    unrecoverable = unrecoverable.filter((e) => candidates.has(e.tag ?? ''));
    recovery.unrecoverableClasses = unrecoverable.length;
    if (obfuscated !== null) obfuscated = { ...obfuscated, sourceSignals: unrecoverable.length };
  }
  if (recoveredPath !== null && recovery !== null && !recovery.fallback) {
    unsupported = [...unsupported, ...unrecoverable, ...(translated !== null ? [obfuscationRecoveredEntry()] : [])];
  }

  // Unsupported list: after success, or after a failure once Convert completed (Req 9.6).
  let writeFailed = false;
  if (artifact !== null && finalReport !== null) {
    const files = [
      { name: 'unsupported-features.json', label: 'unsupported features', text: serialiseUnsupported(unsupported) },
      { name: 'translation-report.json', label: 'translation report', text: serialiseReport(finalReport) },
    ];
    for (const f of files) {
      if (failure !== null && isRefusal(failure)) {
        io.err(`${f.label} (not written, output directory left untouched):\n${f.text}`);
        continue;
      }
      try {
        await mkdir(outputDir, { recursive: true });
        await writeFile(join(outputDir, f.name), f.text, 'utf8');
      } catch (err) {
        io.err(`error [pipeline]: cannot write ${f.name}: ${messageOf(err)}\n`);
        io.err(`${f.label}:\n${f.text}`);
        writeFailed = true;
      }
    }
  }

  if (ownsWorkDir && !args.keepWork) {
    await rm(workDir, { recursive: true, force: true }).catch(() => undefined);
  }

  if (failure !== null && isRefusal(failure)) return 2;

  // One decision per run (D-A1).
  if (failure instanceof FactsRefusedError) {
    classified = { kind: 'refused', reasonCode: failure.reasonCode, ...(failure.reason !== undefined ? { reason: failure.reason } : {}) };
  } else if (failure === null && writeFailed) {
    classified = { kind: 'internal', reasonCode: 'internal-error', stage: 'pipeline' };
    referenceId = await writeFailureLogs(new Error('cannot write output files'), 'pipeline', false, resolve(args.swfPath), outputDir);
  }
  if (classified !== null && classified.kind === 'internal' && referenceId !== null) {
    classified = { ...classified, reason: failedReason(classified.reason ?? reasonSentence('internal-error'), referenceId) };
  }
  const ranToGate = failure === null && finalReport !== null && gate !== null;
  // flash-api-gap is a Translation_Report problem kind, so it is read from the report (structured), not from the unsupported list.
  const flashGapEntries = (finalReport?.problems ?? [])
    .filter((p) => p.kind === 'flash-api-gap')
    .map((p) => ({ kind: p.kind, example: p.message }));
  // A child SWF gap names the file (its tag) as the example. AVM1: an untranslated unit's gap example names the
  // script and the construct (contract point 4).
  const gapEntries = unsupported.map((u) =>
    u.kind === 'child-swf'
      ? { kind: u.kind, example: u.tag }
      : avm1 !== null && u.kind === 'untranslated-code'
        ? { kind: u.kind, example: u.message }
        : u,
  );
  const gaps = ranToGate ? summariseGaps([...gapEntries, ...flashGapEntries], {
        typeErrors: numbersOf(finalReport, 0).typeErrors,
        notConsideredClasses: numbersOf(finalReport, 0, 0, facts?.abcClassCount ?? null).notConsideredClasses ?? 0,
        droppedPlacements: artifact?.stats.placementsDropped ?? 0,
        embeddedSwfs: { count: embeddedList.length, examples: embeddedList.slice(0, 5).map(embeddedSwfExample) },
      }) : [];
  const embeddedSummary = summariseEmbeddedSwfs(embeddedList);
  const registered = new Set((finalReport?.classes ?? []).filter((c) => !c.omitted).map((c) => c.className));
  const stubDependents = countStubDependents((translated?.classes ?? []).filter((c) => registered.has(c.className)));
  const numbers = ranToGate ? numbersOf(finalReport, artifact?.stats.placementsDropped ?? 0, stubDependents, facts?.abcClassCount ?? null) : null;
  // Recovery counts come from the Translation_Report numbers: translated classes of the recovered copy (0 after a fallback).
  if (recovery !== null && numbers !== null) {
    recovery.candidateClasses = numbers.candidateClasses;
    recovery.recoveredClasses = recovery.fallback || recoveredPath === null ? 0 : numbers.translatedClasses;
  }
  const decision = decideOutcome({
    facts,
    stages: stageRecords,
    failure: classified,
    numbers,
    gaps,
    limits: runLimits,
    recovery,
    embeddedSwfs: embeddedSummary,
    unwrapped,
  });

  const record: OutcomeRecord = {
    formatVersion: 1,
    outcome: decision.outcome,
    reasonCode: decision.reasonCode,
    reason: decision.reason,
    facts,
    numbers,
    gaps,
    limits: runLimits,
    stages: stageRecords,
    obfuscated,
    recovery,
    referenceId: decision.outcome === 'failed' ? referenceId : null,
    ...(embeddedSummary !== null ? { embeddedSwfs: embeddedSummary } : {}),
    ...(unwrapped !== null ? { unwrapped } : {}),
  };
  if (decision.outcome === 'refused' || decision.outcome === 'failed') {
    // Requirement 9: remove only what this run wrote. The Emit refusals returned above and never reach here.
    await removePlanned(
      outputDir,
      planCleanup({ preExisting, writtenByRun: [...journal, ...emittedFiles], keep: [] }),
    );
  }
  await mkdir(outputDir, { recursive: true }).catch(() => undefined);
  await writeOutcomeFile(
    outputDir,
    record,
    { writeFile: (p, text) => writeFile(p, text, 'utf8'), rename, remove: (p) => rm(p, { force: true }) },
    process.pid,
  );

  const isProject = decision.outcome === 'converted' || decision.outcome === 'converted-with-gaps';
  if (isProject) io.out(`Done: ${outputDir}\n`);
  io.out(`${outcomeLine(decision)}\n`);
  return decision.exitCode;
}
