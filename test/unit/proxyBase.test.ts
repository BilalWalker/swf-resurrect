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

const scene = { formatVersion: 1, rootSymbolId: 0, symbols: { '0': { type: 'sprite', frames: [], labels: {}, className: 'Keys' } } } as unknown as SceneJson;
const keys = (head: string, imports: string): string =>
  `package {\n${imports}  public class Keys extends ${head} {\n    public function Keys() {\n    }\n  }\n}\n`;

function plan(head: string, imports: string) {
  const cls = planTranslate([{ className: 'Keys', source: keys(head, imports) }], scene, tsSyntaxCheck).classes[0];
  if (!cls) throw new Error('no class');
  return cls;
}
const asOmission = (unsupportedBase: string | undefined, handwritten: boolean): OmissionClass => ({
  className: 'Keys', path: 'src/Keys.ts', extendsQualified: null, importsQualified: [], handwritten, produced: true,
  ...(unsupportedBase === undefined ? {} : { unsupportedBase }),
});

describe('a class that extends flash.utils.Proxy', () => {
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

describe('a class that extends flash.utils.Proxy, with a Shim Proxy (D21)', () => {
  const names = new Set([...SHIM_AS3_NAMES, 'Proxy']);
  const src = (head: string, imports: string): string =>
    `package {\n${imports}  use namespace flash_proxy;\n  public dynamic class Keys extends ${head} {\n    public function Keys() {\n    }\n` +
    `    override flash_proxy function getProperty(name:*):* {\n      return name;\n    }\n` +
    `    override flash_proxy function setProperty(name:*, value:*):void {\n    }\n  }\n}\n`;
  for (const [label, head, imports] of [
    ['imported', 'Proxy', '  import flash.utils.Proxy;\n  import flash.utils.flash_proxy;\n'],
    ['wildcard', 'Proxy', '  import flash.utils.*;\n'],
    ['qualified', 'flash.utils.Proxy', ''],
  ] as const) {
    it(`binds the base to the Shim Proxy and keeps the flash_proxy overrides as public methods (${label})`, () => {
      const r = translate(src(head, imports), {
        shimNames: names, selfQualified: 'Keys', siblingClasses: new Set(['Keys']) as never, syntaxCheck: tsSyntaxCheck,
      });
      expect(r.classes.find((c) => c.name === 'Keys')?.unsupportedBase).toBeUndefined();
      expect(r.text).toContain('export class Keys extends Proxy {');
      expect(r.text).toMatch(/import \{[^}]*\bProxy\b[^}]*\} from '\.\.\/shim';/);
      expect(r.text).toContain('public override getProperty(name: any): any {');
      expect(r.text).toContain('public override setProperty(name: any, value: any): void {');
      expect(r.text).not.toContain('flash_utils_Proxy');
    });
  }
});
