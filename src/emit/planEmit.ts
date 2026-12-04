// Pure emit planning: no node:fs, no clock, no randomness. Same input, same plan.
import type { SceneJson } from '../../template/runtime/scene';
import { symbolClassNames } from '../../template/runtime/scene';
import type { ShapeFile } from '../convert/convertModel';
import { patchMainForAvm1, renderAvm1Index, renderAvm1UnitFile } from './avm1Files';
import type { Avm1EmitInput } from './avm1Files';
import type { ClassConstant, TranslatedClass } from '../translate/planTranslate';
import { DESCRIBE_TYPE_READ } from '../translate/rewrite';
import { isCutData } from '../translate/classCuts';
import { canonicalClassPath, parseQualifiedName, relativeSpecifier, shimSpecifier } from '../convert/qualifiedName';
import type { QualifiedName } from '../convert/qualifiedName';
import { buildBindings, planClassPaths, resolveImportLines } from './classPaths';
import type { ClassPathEntry } from './classPaths';
import { exportedNames } from './exportedNames';
import { buildPackageJson } from './packageJson';
import { SHIM_EXPORT_NAMES, SHIM_MEMBER_TABLE } from '../translate/shimMembers.generated';

export interface TemplateFile {
  path: string; // posix, relative to the template root
  content: string;
}
export interface HandwrittenClass {
  className: string;
  fileName: string; // e.g. "LeftButton.ts"
  source: string;
}
export interface EmittedFile {
  path: string; // posix, relative to the output root
  content: string;
}
export interface EmitInput {
  scene: SceneJson;
  sceneJson: string; // canonical text of scene.json
  templates: TemplateFile[];
  /** The game's name: the text of `<title>` in index.html, which the loading panel shows (real-games Requirement 26). Absent: the template's own. */
  title?: string;
  /** Emitted translated classes (the emit closure). */
  translated: readonly TranslatedClass[];
  /** Override_Directory contents: an override replaces the translated text of the same class. */
  handwritten: HandwrittenClass[];
  /** ActionScript 1/2 (AVM1 contract point 4): the translated units. Absent for an AS3 file, whose plan is unchanged. */
  avm1?: Avm1EmitInput;
  /** Bitmap characters linked to a class (Convert), for classes.ts. */
  embeddedBitmaps?: ReadonlyArray<{ className: string; image: string }>;
  /** DefineBinaryData characters linked to a class (Convert), for classes.ts and assets/binary/. */
  embeddedBinaries?: ReadonlyArray<{ className: string; file: string }>;
}

/** A class file in the plan, as the omission decision needs it. */
export interface PlannedClass {
  className: string;
  path: string; // posix, relative to the output root
  handwritten: boolean;
}

export interface PlanEmitResult {
  files: EmittedFile[];
  warnings: string[];
  classes: PlannedClass[]; // sorted by className
  /** Chosen path of every class file, sorted by className. */
  classPaths: ClassPathEntry[];
  /** `binary/<id>.bin` files that classes.ts lists (relative to assets/), sorted; Emit copies them. */
  binaryFiles: string[];
}

const CLASSES_PATH = 'src/classes.ts';
const MAIN_PATH = 'src/main.ts';
const AVM1_RUNTIME_DIR = 'avm1/';
const PACKAGE_PATH = 'package.json';
const INDEX_PATH = 'index.html';

/** index.html with the text of its `<title>` replaced by the game's name, HTML-escaped; unchanged when it has no title. */
export function withTitle(html: string, title: string): string {
  const text = title.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  if (text === '') return html;
  return html.replace(/<title>[^<]*<\/title>/, () => `<title>${text}</title>`);
}

function byCodeUnit(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function lf(text: string): string {
  return text.replace(/\r\n?/g, '\n');
}

/** Class names linked in the Symbol_Table, sorted and de-duplicated. */
function linkedClassNames(scene: SceneJson): Set<string> {
  const names = new Set<string>();
  for (const key of Object.keys(scene.symbols)) {
    const symbol = scene.symbols[key];
    if (symbol.type === 'sprite' || symbol.type === 'button') for (const n of symbolClassNames(symbol)) names.add(n);
  }
  return names;
}

/**
 * The Flash classes of the Shim that code names in a string, `"flash.events.Event"` -> `Event`, so getDefinitionByName
 * finds them as Flash does. Only names written out whole in code (not in a comment) whose class the Shim has.
 */
export function flashDefinitionNames(texts: readonly string[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const text of texts) {
    for (const line of text.split('\n')) {
      if (line.trimStart().startsWith('//')) continue;
      for (const m of line.matchAll(/["']((?:flash|fl)\.[a-z][a-zA-Z0-9]*(?:\.[a-z][a-zA-Z0-9]*)*\.([A-Z][A-Za-z0-9_]*))["']/g)) {
        if (Object.prototype.hasOwnProperty.call(SHIM_MEMBER_TABLE, m[2]) && SHIM_EXPORT_NAMES.includes(m[2])) out.set(m[1], m[2]);
      }
    }
  }
  return new Map([...out].sort((a, b) => byCodeUnit(a[0], b[0])));
}

/** `getDefinitionByName(`, or `.getDefinition(` and `.hasDefinition(` of an ApplicationDomain. */
const LOOKUP_CALL = /getDefinitionByName\(|\.(?:getDefinition|hasDefinition)\(/;

/**
 * True when a code line (not in a `//` comment line or a block comment) of the class looks a class up by name:
 * through `getDefinitionByName(`, or through `getDefinition(` or `hasDefinition(` of an ApplicationDomain (D-E2).
 */
export function callsDefinitionLookup(text: string): boolean {
  const code = text.replace(/\/\*[\s\S]*?(\*\/|$)/g, ' ');
  for (const line of code.split('\n')) {
    const t = line.trimStart();
    if (!t.startsWith('//') && LOOKUP_CALL.test(t)) return true;
  }
  return false;
}

/**
 * Registry source: exactly the Scene_JSON-linked names found in classNames and not in omitted,
 * sorted by code unit. An omitted class has no import and no entry.
 */
export function buildClassesTs(
  scene: SceneJson,
  classNames: readonly string[],
  omitted: ReadonlySet<QualifiedName> = new Set(),
  chosen: ReadonlyMap<string, string> = new Map(),
  /** Also register every emitted class for getDefinitionByName (import-cycle cut, Requirement 37.4). */
  registerAll = false,
  /** With registerAll: Shim classes to register under the Flash names code looks them up by (flashDefinitionNames). */
  shimDefinitions: ReadonlyMap<string, string> = new Map(),
  /** Bitmap characters linked to a class: the class takes the image (a Bitmap or BitmapData subclass). */
  embeddedBitmaps: ReadonlyArray<{ className: string; image: string }> = [],
  /** With registerAll: the public constants of each class, when some class calls describeType (real-games D39); null otherwise. */
  describedConstants: ReadonlyMap<string, readonly ClassConstant[]> | null = null,
  /** DefineBinaryData characters linked to a class: the class takes the bytes (a ByteArray subclass). */
  embeddedBinaries: ReadonlyArray<{ className: string; file: string }> = [],
): string {
  const linked = linkedClassNames(scene);
  const present = [...new Set(classNames)].filter((n) => !omitted.has(n)).sort(byCodeUnit);
  const used = present.filter((n) => linked.has(n));
  const embedded = embeddedBitmaps.filter((e) => present.includes(e.className));
  const binaries = embeddedBinaries.filter((e) => present.includes(e.className));
  const imported = [...new Set([...(registerAll ? present : used), ...embedded.map((e) => e.className), ...binaries.map((e) => e.className)])].sort(byCodeUnit);
  const lines: string[] = [
    '// Generated by swf-resurrect. Maps linked class names to translated classes.',
    '// Symbols without an entry run as a plain MovieClip.',
  ];
  const bindings = buildBindings(imported);
  const shimClasses = registerAll ? [...new Set(shimDefinitions.values())].sort(byCodeUnit) : [];
  const describe = registerAll && describedConstants !== null;
  if (registerAll) {
    const names = ['registerDefinitions', ...(describe ? ['XML', 'getQualifiedClassName', 'getQualifiedSuperclassName'] : []), ...shimClasses.map((c) => `${c} as Shim_${c}`)];
    lines.push(`import { ${names.join(', ')} } from '${shimSpecifier(CLASSES_PATH)}';`);
    if (describe) lines.push(`import { namedLimit } from '${shimSpecifier(CLASSES_PATH)}/errorSink';`);
  }
  for (const n of imported) {
    const { simple } = parseQualifiedName(n);
    const binding = bindings.get(n) as string;
    const spec = relativeSpecifier(CLASSES_PATH, chosen.get(n) ?? canonicalClassPath(n));
    lines.push(`import { ${binding === simple ? simple : `${simple} as ${binding}`} } from '${spec}';`);
  }
  if (registerAll) {
    lines.push('', '// Every emitted class, by Qualified_Name, for getDefinitionByName; filled before the Player is constructed.');
    lines.push('registerDefinitions({');
    for (const n of imported) lines.push(`  ${JSON.stringify(n)}: ${bindings.get(n)},`);
    // Flash classes of the Shim that code looks up by name (for example "flash.events.Event").
    for (const [q, c] of shimDefinitions) if (!imported.includes(q)) lines.push(`  ${JSON.stringify(q)}: Shim_${c},`);
    if (describe) lines.push('  "flash.utils.describeType": describeType,');
    lines.push('});');
  }
  if (describe) lines.push(...describeTypeLines(imported, bindings, describedConstants as ReadonlyMap<string, readonly ClassConstant[]>));
  if (embedded.length > 0) {
    lines.push('', '// Classes linked to a bitmap character, with its image under assets/ (main.ts decodes them before the Player starts).');
    lines.push('export const embeddedBitmaps: ReadonlyArray<readonly [Function, string]> = [');
    for (const e of embedded) lines.push(`  [${bindings.get(e.className)}, ${JSON.stringify(e.image)}],`);
    lines.push('];');
  }
  if (binaries.length > 0) {
    lines.push('', '// Classes linked to a DefineBinaryData character, with its bytes under assets/ (main.ts loads them before the Player starts).');
    lines.push('export const embeddedBinaries: ReadonlyArray<readonly [Function, string]> = [');
    for (const e of binaries) lines.push(`  [${bindings.get(e.className)}, ${JSON.stringify(e.file)}],`);
    lines.push('];');
  }
  if (used.length === 0) {
    lines.push('export const classRegistry: Record<string, never> = {};');
  } else {
    lines.push('', 'export const classRegistry = {');
    for (const n of used) lines.push(`  ${JSON.stringify(n)}: ${bindings.get(n)},`);
    lines.push('};');
  }
  return lines.join('\n') + '\n';
}

/**
 * describeType, partial (real-games D39): the `<type>` Flash gives for a class (its static constants, variables and
 * public static accessors) or an instance (its instance constants, variables and public accessors, inherited ones included), as E4X XML. Every other part is left out,
 * and the first call records the Named_Limit describeType-constants-only.
 */
function describeTypeLines(
  imported: readonly string[], bindings: ReadonlyMap<string, string>, constants: ReadonlyMap<string, readonly ClassConstant[]>,
): string[] {
  const rows = imported.filter((n) => (constants.get(n)?.length ?? 0) > 0);
  return [
    '',
    '// describeType (real-games D39): name, AS3 type and static flag of each public constant or variable (a variable has',
    "// 'variable' as the fourth value), then name, AS3 type, static flag and access of each public accessor.",
    'const describedConstants = new Map<Function, ReadonlyArray<readonly [string, string, boolean, string?]>>([',
    ...rows.map((n) => `  [${bindings.get(n)}, ${JSON.stringify((constants.get(n) ?? []).map((c) => (c.variable === true ? [c.name, c.type, c.isStatic, 'variable'] : c.access === undefined ? [c.name, c.type, c.isStatic] : [c.name, c.type, c.isStatic, c.access])))}],`),
    ']);',
    ...DESCRIBE_TYPE_FUNCTION.split('\n'),
  ];
}

/** The describeType function of classes.ts; it reads describedConstants. */
const DESCRIBE_TYPE_FUNCTION = String.raw`
function xmlAttribute(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

export function describeType(value: any): XML {
  namedLimit('describeType-constants-only', 'describeType lists constants, variables and public accessors of translated classes only: methods, the accessors of a Flash base class, the prototype accessor, metadata and factory are left out');
  const isClass = typeof value === 'function';
  const cls: unknown = isClass ? value : value?.constructor;
  const base = isClass ? 'Class' : getQualifiedSuperclassName(value);
  const head = '<type name="' + xmlAttribute(getQualifiedClassName(value)) + '"' + (base === null ? '' : ' base="' + xmlAttribute(base) + '"');
  const lines = [head + ' isDynamic="' + isClass + '" isFinal="' + isClass + '" isStatic="' + isClass + '">'];
  if (isClass) lines.push('<extendsClass type="Class"/>', '<extendsClass type="Object"/>');
  // A class lists its own static constants, variables and accessors; an instance those of its class and of its bases.
  // An instance accessor is listed once: a getter and a setter declared in different classes of the chain join.
  const accessors = new Map<string, { access: string; type: string; by: string }>();
  for (let c = cls; typeof c === 'function' && c !== Function.prototype; c = isClass ? null : Object.getPrototypeOf(c)) {
    for (const [name, type, isStatic, access] of describedConstants.get(c) ?? []) {
      if (isStatic !== isClass) continue;
      if (access === 'variable') lines.push('<variable name="' + xmlAttribute(name) + '" type="' + xmlAttribute(type) + '"/>');
      else if (access === undefined) lines.push('<constant name="' + xmlAttribute(name) + '" type="' + xmlAttribute(type) + '"/>');
      else {
        const seen = accessors.get(name);
        if (seen === undefined) accessors.set(name, { access, type, by: getQualifiedClassName(c) as string });
        else if (seen.access !== access) seen.access = 'readwrite';
      }
    }
  }
  for (const [name, a] of accessors) lines.push('<accessor name="' + xmlAttribute(name) + '" access="' + a.access + '" type="' + xmlAttribute(a.type) + '" declaredBy="' + xmlAttribute(a.by) + '"/>');
  lines.push('</type>');
  return new XML(lines.join(''));
}`;

export function planEmitDetailed(
  input: EmitInput,
  shapeContents: ShapeFile[],
  omitted: ReadonlySet<QualifiedName> = new Set(),
): PlanEmitResult {
  const files = new Map<string, string>();
  const warnings: string[] = [];

  for (const t of input.templates) {
    const name = t.path.split('/').pop() ?? t.path;
    if (name === '.gitkeep') continue;
    if (t.path === CLASSES_PATH || t.path === PACKAGE_PATH) continue; // generated below
    // The AVM1 runtime (template/avm1/) goes only into an ActionScript 1/2 project, so an AS3 project stays as it was.
    if (input.avm1 === undefined && t.path.startsWith(AVM1_RUNTIME_DIR)) continue;
    files.set(t.path, t.path === INDEX_PATH && input.title !== undefined ? withTitle(lf(t.content), input.title) : lf(t.content));
  }

  const linked = linkedClassNames(input.scene);
  const sources = new Map<string, string>(); // class name -> source text
  const overridden = new Set<string>();
  for (const c of input.translated) sources.set(c.className, c.text);
  const overrides = [...input.handwritten].sort((a, b) => byCodeUnit(a.className, b.className));
  for (const h of overrides) {
    if (linked.has(h.className) || sources.has(h.className)) {
      sources.set(h.className, h.source);
      overridden.add(h.className);
    }
    else warnings.push(`Override ${h.fileName} ignored: ${h.className} is not a linked or emitted class`);
  }

  const names = [...sources.keys()].sort(byCodeUnit);

  files.set(PACKAGE_PATH, buildPackageJson());
  files.set('assets/scene.json', lf(input.sceneJson));
  for (const shape of shapeContents) files.set(`assets/${shape.fileName}`, lf(shape.content));

  // Class paths: every other planned file is reserved, so a class never takes its name.
  const choices = planClassPaths(names, [...files.keys(), CLASSES_PATH]);
  const chosen = new Map(choices.map((c) => [c.className, c.path]));
  const translatedBy = new Map(input.translated.map((c) => [c.className, c]));
  for (const n of names) {
    const path = chosen.get(n) as string;
    const t = translatedBy.get(n);
    const text = lf(sources.get(n) as string);
    // Only translated text carries recorded import lines; an override is written as it is.
    files.set(path, t !== undefined && !overridden.has(n) ? resolveImportLines(text, t.importRecords, path, chosen) : text);
  }
  // Every emitted class is registered for getDefinitionByName when some class looks one up (D-E2), as Ruffle finds any loaded class by name.
  const lookup = input.translated.some((c) => (c.cutSites?.length ?? 0) > 0) || names.some((n) => callsDefinitionLookup(sources.get(n) as string));
  // A D5 fallback file is comments only and exports nothing: the registry must not import it (TS2306). Its symbol runs as a plain MovieClip.
  // The same holds for any translated file whose text exports no binding of the class's own name, whatever left it
  // so (a package-level `public const Style = ...` has no class to export): the registry imports that name, and a
  // missing export stops the bundler for the whole project. Text whose exports cannot be told is left registered.
  const noExport = input.translated
    .filter((c) => {
      if (overridden.has(c.className)) return false;
      if (c.parseFailed === true) return true;
      const exported = exportedNames(lf(sources.get(c.className) as string));
      return exported !== null && !exported.has(parseQualifiedName(c.className).simple);
    })
    .map((c) => c.className);
  const shimDefinitions = lookup ? flashDefinitionNames(names.map((n) => sources.get(n) as string)) : new Map<string, string>();
  // describeType is written into classes.ts when some class calls it (real-games D39).
  const describes = names.some((n) => (sources.get(n) as string).includes(DESCRIBE_TYPE_READ));
  const describedConstants = describes ? new Map(input.translated.map((c) => [c.className, c.constants ?? []] as const)) : null;
  // Binary data (real-games Requirement 9.6): for a class that is emitted, and not data of a cut class.
  const classOmitted = noExport.length === 0 ? omitted : new Set([...omitted, ...noExport]);
  const cutIds = new Set(input.translated.flatMap((c) => (c.classCut === undefined ? [] : [c.classCut.limitId])));
  const binaries = (input.embeddedBinaries ?? []).filter((e) => names.includes(e.className) && !classOmitted.has(e.className) && !isCutData(e.className, cutIds));
  files.set(CLASSES_PATH, buildClassesTs(input.scene, names, classOmitted, chosen, lookup, shimDefinitions, input.embeddedBitmaps ?? [], describedConstants, binaries));

  // AVM1: one file per translated unit, the index that registers them, and main.ts started with them.
  if (input.avm1 !== undefined) {
    for (const u of input.avm1.units) files.set(`src/avm1/${u.unit.id}.ts`, renderAvm1UnitFile(u.unit, u.code));
    files.set('src/avm1/index.ts', renderAvm1Index(input.avm1.units.map((u) => u.unit), input.avm1.swfVersion, input.avm1.exports, input.avm1.fileLength));
    const main = files.get(MAIN_PATH);
    if (main === undefined) throw new Error(`template has no ${MAIN_PATH}; the AVM1 start cannot be added`);
    files.set(MAIN_PATH, patchMainForAvm1(main));
  }

  return {
    files: [...files.keys()].sort(byCodeUnit).map((path) => ({ path, content: files.get(path) as string })),
    warnings,
    classes: names.map((n) => ({ className: n, path: chosen.get(n) as string, handwritten: overridden.has(n) })),
    classPaths: choices.map((c) => ({ className: c.className, originalPath: c.originalPath, path: c.path })),
    binaryFiles: [...new Set(binaries.map((e) => e.file))].sort(byCodeUnit),
  };
}

export function planEmit(input: EmitInput, shapeContents: ShapeFile[]): EmittedFile[] {
  return planEmitDetailed(input, shapeContents).files;
}