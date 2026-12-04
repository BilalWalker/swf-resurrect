// Classes the owner decided to cut (real-games Requirement 24.4, design D38). Pure: no node:*.
//
// A cut class is replaced, before translation, by a generated AS3 stand-in with the same base and the same non-private
// members. Each method and getter returns a neutral value; nothing of the cut part is imported. The classes that use the
// cut class then translate as usual instead of being left out with it. The stand-in's constructor records a Named_Limit,
// and the Translation_Report lists the cut, so the run says by name what does not work.

import type { AccessorNode, ClassNode, FieldNode, MethodNode, Node } from './scanner';
import { scan } from './scanner';
import { normalizeNewlines, tokenize } from './tokenizer';
import type { Token } from './tokenizer';

export interface ClassCutRule {
  className: string;
  /** The class is cut only when it imports a class of one of these packages (the part that is cut). */
  markerPackages: readonly string[];
  limitId: string;
  detail: string;
  /**
   * Packages whose classes hold data only the cut class reads. When the class is cut, the bytes of a DefineBinaryData
   * linked to a class of one of these packages are not carried into the project (real-games Requirement 9.6).
   */
  dataPackages?: readonly string[];
  /** AS3 bodies for named stand-in methods of the cut class, by method name (owner decision 21). */
  bodies?: Readonly<Record<string, string>>;
}

/** The table of cut classes. One row per owner decision; nothing else is cut. */
export const CLASS_CUTS: readonly ClassCutRule[] = [
  {
    // Owner decision 9 (2026-12-03): "yeah cut the gamemusicemu please". libgme is C code compiled with Alchemy.
    className: 'com.gme.GameMusicEmu',
    // libgme as built by Alchemy 2 / FlasCC (`sample.libgme`, mario_crossover_3) or by Alchemy 1 (`cmodule.libgme`, super-mario-crossover).
    markerPackages: ['sample.libgme', 'cmodule.libgme'],
    limitId: 'class-cut:com.gme.GameMusicEmu',
    detail: 'GameMusicEmu is cut: it plays music through libgme (Alchemy), so music does not play',
    // The music GameMusicEmu plays (mario_crossover_3: 437 song classes in com.explodingRabbit.cross.games, 4 NSF
    // classes in com.smbc.sound, 27 MB) and the libgme part (60 small files, packages starting sample.libgme).
    dataPackages: ['com.explodingRabbit.cross.games', 'com.smbc.sound', 'sample.libgme', 'cmodule.libgme'],
    // Owner decision 21 (2026-12-04): `recordTrack(buf, ms)` writes silence, msToBytes(ms) zero bytes (44100 stereo
    // float samples a second, 8 bytes each, rounded to a whole sample) or one zero sample for 0 ms, then rewinds the
    // buffer. mario_crossover_3 `SoundManager.playEmulatedSfx` throws when the recorded buffer is empty, which stopped
    // `Level.gameLoop` on every tick with a sound and the loading of the sounds at start. Still no sound.
    bodies: {
      recordTrack:
        'var buf:* = rest[0]; if (buf) { var n:int = Math.round(int(rest[1]) / 1000 * 352800); var r:int = n % 8; ' +
        'if (r < 4) { n -= r; } else { n += 8 - r; } if (n < 8) { n = 8; } buf.length = buf.position + n; buf.position = 0; }',
    },
  },
];

/**
 * True when the class is in a data package of a rule whose class is cut in this project (`cutLimitIds`, the limit ids
 * of the cut classes). A package matches the class's package or a package it starts (`sample.libgme_2F_...`).
 */
export function isCutData(className: string, cutLimitIds: ReadonlySet<string>): boolean {
  const pkg = className.includes('.') ? className.slice(0, className.lastIndexOf('.')) : '';
  return CLASS_CUTS.some((r) => cutLimitIds.has(r.limitId) && (r.dataPackages ?? []).some((d) => pkg === d || pkg.startsWith(d)));
}

export interface ClassCut {
  limitId: string;
  detail: string;
}

const KEPT_TYPES: ReadonlySet<string> = new Set(['Boolean', 'int', 'uint', 'Number', 'String', 'Object', 'Array', 'Function', 'Class', '*']);
const KEPT_MODIFIERS: ReadonlySet<string> = new Set(['public', 'protected', 'internal', 'static', 'override', 'final']);

function neutralOf(type: string): string {
  if (type === 'Boolean') return 'false';
  if (type === 'int' || type === 'uint' || type === 'Number') return '0';
  return 'null';
}

interface Ctx {
  source: string;
  tokens: Token[];
  /** Simple names imported from flash.* packages: those types stay. */
  flashTypes: ReadonlySet<string>;
}

function rangeText(c: Ctx, from: number, to: number): string {
  return c.source.slice(c.tokens[from].start, c.tokens[to - 1].end);
}

function keptType(c: Ctx, type: string | null): string {
  if (type === null) return '*';
  return KEPT_TYPES.has(type) || c.flashTypes.has(type) ? type : '*';
}

/** The member's modifiers, or null when it is private or in a user namespace (no other class reaches it). */
function modifiersOf(mods: readonly string[]): string | null {
  if (mods.some((m) => !KEPT_MODIFIERS.has(m))) return null;
  return mods.join(' ');
}

/** The initialiser of a static constant when it is numbers and other kept constants only; else null. */
function constInit(c: Ctx, from: number, to: number, constants: ReadonlySet<string>): string | null {
  for (let i = from; i < to; i++) {
    const t = c.tokens[i];
    if (t.kind === 'comment') continue;
    if (t.kind === 'num' || t.kind === 'str') continue;
    if (t.kind === 'punct' && ['+', '-', '*', '/', '(', ')'].includes(t.text)) continue;
    if (t.kind === 'id' && (constants.has(t.text) || t.text === 'true' || t.text === 'false')) continue;
    return null;
  }
  return rangeText(c, from, to);
}

function fieldLines(c: Ctx, f: FieldNode, constants: Set<string>): string[] {
  const mods = modifiersOf(f.modifiers);
  if (mods === null) return [];
  const out: string[] = [];
  for (const d of f.decl.declarators) {
    const type = keptType(c, d.typeText);
    const init = f.decl.isConst && f.modifiers.includes('static') && d.init !== null ? constInit(c, d.init.from, d.init.to, constants) : null;
    if (init !== null) {
      constants.add(d.name);
      out.push(`${mods} const ${d.name}:${type} = ${init};`);
    } else {
      out.push(`${mods} var ${d.name}:${type} = ${neutralOf(type)};`);
    }
  }
  return out;
}

function functionLines(c: Ctx, m: MethodNode | AccessorNode, className: string, hasBase: boolean, bodies: Readonly<Record<string, string>> = {}): string[] {
  if (m.kind === 'method' && m.isConstructor) return [`public function ${className}(...rest) { ${hasBase ? 'super(); ' : ''}}`];
  const mods = modifiersOf(m.modifiers);
  if (mods === null) return [];
  const raw = m.returnType === null ? null : rangeText(c, m.returnType.from, m.returnType.to);
  const ret = raw === 'void' ? 'void' : keptType(c, raw);
  if (m.kind === 'accessor' && m.accessor === 'set') {
    return [`${mods} function set ${m.name}(value:${keptType(c, m.params[0]?.typeText ?? null)}):void { }`];
  }
  const kw = m.kind === 'accessor' ? 'get ' : '';
  const params = m.kind === 'accessor' ? '' : '...rest';
  const own = m.kind === 'method' && Object.hasOwn(bodies, m.name) ? bodies[m.name] : null;
  const body = own !== null ? `${own} ` : ret === 'void' ? '' : `return ${neutralOf(ret)}; `;
  return [`${mods} function ${kw}${m.name}(${params}):${ret} { ${body}}`];
}

function findClass(nodes: readonly Node[], name: string): { cls: ClassNode; pkg: string; imports: string[] } | null {
  for (const n of nodes) {
    if (n.kind !== 'package') continue;
    const imports = n.body.filter((b) => b.kind === 'import').map((b) => (b.kind === 'import' ? (b.wildcard ? `${b.path}.*` : b.path) : ''));
    const cls = n.body.find((b): b is ClassNode => b.kind === 'class' && b.name === name);
    if (cls !== undefined) return { cls, pkg: n.name, imports };
  }
  return null;
}

/** The rule that cuts this class, when its source imports the rule's marker package; else null. */
export function classCutRule(className: string, source: string): ClassCutRule | null {
  const rule = CLASS_CUTS.find((r) => r.className === className);
  if (rule === undefined) return null;
  const nodes = scan(tokenize(normalizeNewlines(source))).nodes;
  const found = findClass(nodes, className.slice(className.lastIndexOf('.') + 1));
  if (found === null) return null;
  return found.imports.some((p) => rule.markerPackages.some((m) => p.startsWith(`${m}.`))) ? rule : null;
}

/**
 * The AS3 stand-in of a cut class: its package, its flash.* imports, its base when that is a Flash class, and its
 * non-private members with neutral bodies. Null when the class is not cut.
 */
export function cutStandIn(className: string, rawSource: string): { source: string; cut: ClassCut } | null {
  const rule = classCutRule(className, rawSource);
  if (rule === null) return null;
  const source = normalizeNewlines(rawSource);
  const tokens = tokenize(source);
  const simple = className.slice(className.lastIndexOf('.') + 1);
  const found = findClass(scan(tokens).nodes, simple);
  if (found === null) return null;
  const flashImports = found.imports.filter((p) => p.startsWith('flash.') && !p.endsWith('.*'));
  const c: Ctx = { source, tokens, flashTypes: new Set(flashImports.map((p) => p.slice(p.lastIndexOf('.') + 1))) };
  const base = found.cls.extendsName !== null && c.flashTypes.has(found.cls.extendsName) ? found.cls.extendsName : null;
  const constants = new Set<string>();
  const members: string[] = [];
  let hasConstructor = false;
  for (const m of found.cls.body.nodes) {
    if (m.kind === 'field') members.push(...fieldLines(c, m, constants));
    else if (m.kind === 'method' || m.kind === 'accessor') {
      if (m.kind === 'method' && m.isConstructor) hasConstructor = true;
      members.push(...functionLines(c, m, simple, base !== null, rule.bodies));
    }
  }
  if (!hasConstructor) members.unshift(...functionLines(c, { kind: 'method', isConstructor: true } as MethodNode, simple, base !== null));
  const lines = [
    `package ${found.pkg}`,
    '{',
    ...flashImports.map((p) => `   import ${p};`),
    '',
    `   public class ${simple}${base === null ? '' : ` extends ${base}`}`,
    '   {',
    ...members.map((m) => `      ${m}`),
    '   }',
    '}',
    '',
  ];
  return { source: lines.join('\n'), cut: { limitId: rule.limitId, detail: rule.detail } };
}

/**
 * Makes the translated stand-in record its Named_Limit when it is constructed. The lines stay where they are: the
 * import joins the line of `export class` (Emit rewrites the recorded import lines by number) and the call joins the
 * line of `super();` (or of the constructor's `{`).
 */
export function withNamedLimit(text: string, cut: ClassCut, depth: number): string {
  const shim = /from '((?:\.\.\/)+)shim'/.exec(text);
  const prefix = shim !== null ? shim[1] : '../'.repeat(depth + 1);
  const call = `namedLimit(${JSON.stringify(cut.limitId)}, ${JSON.stringify(cut.detail)});`;
  const lines = text.split('\n');
  const head = lines.findIndex((l) => l.startsWith('export class '));
  if (head < 0) return text;
  const at = lines.findIndex((l) => /^\s*super\(\);\s*$/.test(l));
  if (at >= 0) lines[at] = `${lines[at]} ${call}`;
  else {
    const ctor = lines.findIndex((l) => /\bconstructor\(.*\{\s*$/.test(l));
    if (ctor < 0) return text;
    lines[ctor] = `${lines[ctor]} ${call}`;
  }
  lines[head] = `import { namedLimit } from '${prefix}shim/errorSink'; ${lines[head]}`;
  return lines.join('\n');
}
