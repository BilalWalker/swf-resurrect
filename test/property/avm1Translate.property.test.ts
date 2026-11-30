// Properties of the AVM1 translator (contract point 2) that hold for all inputs.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { translateAvm1Unit } from '../../src/avm1/translate/translate';
import type { Avm1ScriptUnit } from '../../src/avm1/types';
import { renderAvm1UnitFile } from '../../src/emit/avm1Files';
import { evalTranslated } from '../support/evalTranslated';
import { makeRt, makeScope } from '../support/avm1StandIn/rt';
import type { Avm1Object } from '../support/avm1StandIn/rt';
import { fcConfig } from './config';

function frameUnit(source: string): Avm1ScriptUnit {
  return { id: 'p', kind: 'frame', owner: { type: 'root' }, frame: 1, events: [], className: null, sourcePath: 'scripts/frame_1/DoAction.as', source };
}

/**
 * Expressions over integers, the clip variables a, b, c and calls f(n) that log n: no NaN can arise (no division,
 * no strings), so ECMAScript semantics equal AVM1's for SWF 7 and later and the source itself is the oracle.
 */
const expr: fc.Arbitrary<string> = fc.letrec<{ e: string }>((tie) => ({
  e: fc.oneof(
    { depthSize: 'small', withCrossShrink: true },
    fc.integer({ min: 0, max: 9 }).map(String),
    fc.constantFrom('a', 'b', 'c', 'true', 'false'),
    fc.integer({ min: 0, max: 9 }).map((n) => `f(${n})`),
    fc.tuple(tie('e'), fc.constantFrom('+', '-', '*', '==', '!=', '<', '>', '<=', '>=', '&&', '||', '===', '!=='), tie('e')).map(([l, op, r]) => `(${l} ${op} ${r})`),
    tie('e').map((x) => `(!${x})`),
    tie('e').map((x) => `(-${x})`),
    fc.tuple(tie('e'), tie('e'), tie('e')).map(([t, c, a]) => `(${t} ? ${c} : ${a})`),
  ),
})).e;

function reference(src: string): { value: unknown; log: number[] } {
  const log: number[] = [];
  const env = { a: 3, b: 0, c: 7, f: (n: number) => (log.push(n), n) };
  const value = new Function('env', `with (env) { return (${src}); }`)(env) as unknown;
  return { value, log };
}

function translated(src: string): { value: unknown; log: number[] } {
  const log: number[] = [];
  const clip: Avm1Object = { a: 3, b: 0, c: 7, f: (n: number) => (log.push(n), n) };
  const r = translateAvm1Unit(frameUnit(`var result = ${src};\n`), { swfVersion: 8 });
  if (!r.ok) throw new Error(`not translated: ${JSON.stringify(r.problems)}`);
  const u = frameUnit('');
  const mod = evalTranslated(renderAvm1UnitFile(u, r.code), { '../../avm1/registry': {} });
  (mod.default as (self: Avm1Object, s: unknown, rt: unknown) => void)(clip, makeScope(clip, {}), makeRt());
  return { value: clip.result, log };
}

describe('translateAvm1Unit properties', () => {
  it('keeps the value and the order of side effects of every expression (precedence and evaluation order)', () => {
    fc.assert(
      fc.property(expr, (src) => {
        const want = reference(src);
        const got = translated(src);
        expect(got.log).toEqual(want.log);
        expect(Object.is(got.value, want.value) || got.value === want.value).toBe(true);
      }),
      fcConfig,
    );
  });

  it('reads and writes every free name through s and never as a bare TypeScript name', () => {
    const name = fc.stringMatching(/^[a-z][a-z0-9]{0,5}$/).filter((n) => !['var', 'if', 'do', 'in', 'for', 'new', 'try', 'not', 'and', 'or', 'add', 'eq', 'ne', 'lt', 'gt', 'le', 'ge', 'true', 'false', 'null', 'this', 'super', 'void', 'with', 'case', 'else', 'delete', 'typeof', 'function', 'return', 'break', 'while', 'switch', 'throw', 'catch', 'default', 'continue', 'finally', 'instanceof', 'undefined', 'newline', 'eval', 'set', 'call', 'on', 'class', 'interface', 'import', 'tellTarget', 'ifFrameLoaded', 'onClipEvent'].includes(n));
    fc.assert(
      fc.property(name, name, (x, y) => {
        const r = translateAvm1Unit(frameUnit(`${x} = ${y};\n`), { swfVersion: 8 });
        expect(r).toEqual({ ok: true, code: `s.${x} = s.${y};`, limits: [] });
      }),
      fcConfig,
    );
  });

  it('is total and deterministic: any text gives the same result twice, a translation or named problems with lines', () => {
    const text = fc.oneof(
      fc.string({ maxLength: 60 }),
      fc.array(fc.constantFrom('trace(1);', 'var x = 2;', '{', '}', 'if(x)', 'function f(a){', 'return a;', 'tellTarget("a"){', 'x++;', '§§push(1);', 'on(press){', 'with(o){', '"', '/*'), { maxLength: 12 }).map((p) => p.join('\n')),
    );
    const kind = fc.constantFrom<Avm1ScriptUnit['kind']>('frame', 'button', 'clipEvent', 'class', 'initClip');
    fc.assert(
      fc.property(text, kind, (src, k) => {
        const u: Avm1ScriptUnit = { ...frameUnit(src), kind: k, className: k === 'class' ? 'A' : null };
        const r1 = translateAvm1Unit(u, { swfVersion: 8 });
        const r2 = translateAvm1Unit(u, { swfVersion: 8 });
        expect(r2).toEqual(r1);
        if (!r1.ok) {
          expect(r1.problems.length).toBeGreaterThan(0);
          for (const p of r1.problems) {
            expect(p.construct).not.toBe('');
            expect(p.line).toBeGreaterThanOrEqual(1);
          }
        }
      }),
      fcConfig,
    );
  });
});
