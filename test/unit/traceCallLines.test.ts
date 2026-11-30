// traceCallLines: the lines one ActionScript 1/2 trace call writes (src/verify/core/traceFormat.ts). The cases come
// from the Ruffle avm1 tests named in its doc comment.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { formatTraceCall, splitTraceLines, traceCallLines } from '../../src/verify/core/traceFormat';
import { fcConfig } from '../property/config';

describe('traceCallLines', () => {
  it('gives one empty line for trace("") and keeps the line a trailing newline starts', () => {
    expect(traceCallLines([''])).toEqual(['']);
    expect(traceCallLines(['layer\n'])).toEqual(['layer', '']);
    expect(traceCallLines(['\n/// Start\n'])).toEqual(['', '/// Start', '']);
    expect(traceCallLines(['a', 1])).toEqual(['a 1']);
    expect(traceCallLines(['a\r\nb'])).toEqual(['a', 'b']);
  });

  it('leaves the ActionScript 3 rule as it was: splitTraceLines(formatTraceCall) still gives no line for ""', () => {
    expect(splitTraceLines(formatTraceCall(['']))).toEqual([]);
  });

  it('the lines of a whole run joined with newlines give the text Flash writes, for any calls', () => {
    fc.assert(
      fc.property(fc.array(fc.string({ unit: fc.constantFrom('a', ' ', '\n', 'x') }), { maxLength: 6 }), (texts) => {
        const lines = texts.flatMap((t) => traceCallLines([t]));
        const written = texts.map((t) => `${t}\n`).join('');
        expect(lines).toEqual(splitTraceLines(written));
        expect(lines.length).toBe(texts.reduce((n, t) => n + t.split('\n').length, 0));
      }),
      fcConfig,
    );
  });
});
