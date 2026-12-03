// flash.utils.Proxy: unsupported while the Shim has no Proxy, bound to the Shim class once it has (as3-coverage
// Requirement 20, D21). Fixture_Classes only.
import { describe, expect, it } from 'vitest';
import type { SceneJson } from '../../template/runtime/scene';
import { decideClassOmissions, omissionMessage, type OmissionClass } from '../../src/emit/classOmissions';
import { classifyOverrides } from '../../src/pipeline/handwrittenSet';
import { planTranslate } from '../../src/translate/planTranslate';
import { SHIM_AS3_NAMES } from '../../src/translate/shimNames';
import { translate } from '../../src/translate/translate';
import { tsSyntaxCheck } from '../../src/translate/tsSyntaxCheck';
import { flash_utils_Proxy } from '../../template/shim/FlashProxy';

const scene = { formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: 'Keys' } } } as unknown as SceneJson;
const keys = (head: string, imports: string): string =>
  `package {\n${imports}  public class Keys extends ${head} {\n    public function Keys() {\n    }\n  }\n}\n`;

/** Shim names without the Proxy class: the rule that applies before as3-coverage D21's Shim class. */
const NO_SHIM_PROXY = new Set([...SHIM_AS3_NAMES].filter((n) => n !== 'flash_utils_Proxy'));
function plan(head: string, imports: string) {
  const r = translate(keys(head, imports), {
    shimNames: NO_SHIM_PROXY, selfQualified: 'Keys', siblingClasses: new Set(['Keys']) as never, syntaxCheck: tsSyntaxCheck,
  });
  const cls = r.classes.find((c) => c.name === 'Keys');
  if (!cls) throw new Error('no class');
  return { unsupportedBase: cls.unsupportedBase, text: r.text };
}
const asOmission = (unsupportedBase: string | undefined, handwritten: boolean): OmissionClass => ({
  className: 'Keys', path: 'src/Keys.ts', extendsQualified: null, importsQualified: [], handwritten, produced: true,
  ...(unsupportedBase === undefined ? {} : { unsupportedBase }),
});

describe('a class that extends flash.utils.Proxy, with no Shim Proxy', () => {
  for (const [label, head, imports] of [
    ['imported', 'Proxy', '  import flash.utils.Proxy;\n'],
    ['qualified', 'flash.utils.Proxy', ''],
  ] as const) {
    it(`is named as an unsupported base and left out of the registry (${label})`, () => {
      const cls = plan(head, imports);
      expect(cls.unsupportedBase).toBe('flash.utils.Proxy');
      const [o] = decideClassOmissions([], [asOmission(cls.unsupportedBase, false)], []);
      expect(o?.reason).toEqual({ kind: 'unsupported-base', base: 'flash.utils.Proxy' });
      expect(omissionMessage(o as NonNullable<typeof o>)).toContain('extends flash.utils.Proxy, an unsupported base class');
    });
    it(`never binds Proxy to the JavaScript global (${label})`, () => {
      const text = plan(head, imports).text;
      expect(text).not.toMatch(/extends\s+Proxy\b/);
      expect(text).not.toMatch(/\bProxy\b.*from/);
    });
  }
  it('is not omitted when a Hand_Written_Class replaces it, and the report lists it as hand-written', () => {
    expect(decideClassOmissions([], [asOmission('flash.utils.Proxy', true)], [])).toEqual([]);
    const set = [{ sample: 's', className: 'Keys', reason: 'extends flash.utils.Proxy' }];
    expect(classifyOverrides('s', ['Keys'], set, new Set(['Keys'])).listed).toEqual([
      { className: 'Keys', reason: 'extends flash.utils.Proxy', replacesTranslated: true },
    ]);
  });
  it('leaves a class that extends a source class named Proxy alone', () => {
    const files = [
      { className: 'Proxy', source: 'package {\n  public class Proxy {\n  }\n}\n' },
      { className: 'Keys', source: keys('Proxy', '') },
    ];
    const keysClass = planTranslate(files, scene, tsSyntaxCheck).classes.find((c) => c.className === 'Keys');
    expect(keysClass?.unsupportedBase).toBeUndefined();
  });
});

describe('a class that extends flash.utils.Proxy, with the Shim flash_utils_Proxy (D21)', () => {
  const src = (head: string, imports: string): string =>
    `package {\n${imports}  use namespace flash_proxy;\n  public dynamic class Keys extends ${head} {\n` +
    `    private var owner:Object;\n    public var count:int = 0;\n    public static var made:int;\n` +
    `    public function Keys(o:Object) {\n      owner = o;\n    }\n` +
    `    override flash_proxy function getProperty(name:*):* {\n      return owner[name];\n    }\n` +
    `    override flash_proxy function setProperty(name:*, value:*):void {\n      owner[name] = value;\n    }\n  }\n}\n`;
  for (const [label, head, imports] of [
    ['imported', 'Proxy', '  import flash.utils.Proxy;\n  import flash.utils.flash_proxy;\n'],
    ['wildcard', 'Proxy', '  import flash.utils.*;\n'],
    ['qualified', 'flash.utils.Proxy', ''],
  ] as const) {
    it(`extends flash_utils_Proxy, lists its instance fields, keeps the overrides public (${label})`, () => {
      const c = planTranslate([{ className: 'Keys', source: src(head, imports) }], scene, tsSyntaxCheck).classes[0];
      expect(c?.unsupportedBase).toBeUndefined();
      const text = c?.text ?? '';
      expect(text).toContain('export class Keys extends flash_utils_Proxy {');
      expect(text).toMatch(/import \{[^}]*\bflash_utils_Proxy\b[^}]*\} from '\.\.\/shim';/);
      expect(text).not.toMatch(/\bextends Proxy\b/);
      expect(text).toContain('static readonly _proxyFixedNames: readonly string[] = ["owner", "count"];');
      expect(text).toContain('public override getProperty(name: any): any {');
      expect(text).toContain('public override setProperty(name: any, value: any): void {');
    });
  }
});

describe('a declared field of a Proxy subclass at run time (D21)', () => {
  // The shape the translator writes for GTween's TargetProxy: a declared field, assigned in the constructor.
  class Listed extends flash_utils_Proxy {
    static readonly _proxyFixedNames: readonly string[] = ['target'];
    declare target: Record<string, unknown>;
    constructor(t: Record<string, unknown>) {
      super();
      this.target = t;
    }
    override getProperty(name: any): any {
      return this.target[name];
    }
    override setProperty(name: any, value: any): void {
      this.target[name] = value;
    }
  }
  it('is a member of the object, so the constructor does not reach setProperty and other names do', () => {
    const t: Record<string, unknown> = { x: 1 };
    const p = new Listed(t) as Listed & Record<string, any>;
    expect(p.target).toBe(t);
    expect(p.x).toBe(1);
    p.y = 2;
    expect(t.y).toBe(2);
  });
});
