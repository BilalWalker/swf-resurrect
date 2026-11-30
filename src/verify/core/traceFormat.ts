/** Trace formatting (design section 6, "Trace formatting"). Pure: no node:* imports. */

/** AS3 `trace` format: arguments separated by one space, each through String(). */
export function formatTraceCall(args: readonly unknown[]): string {
  return args.map(String).join(' ');
}

/**
 * The output lines of one ActionScript 1/2 `trace` call: the text and the newline Flash Player writes after it, so
 * every `\n` in the text starts a line and nothing is dropped. `trace("")` is one empty line and `trace("a\n")` is
 * `a` and an empty line (Ruffle avm1 tests `add`: `trace("")` between cases, output.txt an empty line there;
 * `movieclip_blend_mode_property`: `trace(mc.blendMode + "\n")`, output.txt the mode and an empty line). One
 * trailing `\r` per line is removed, as splitTraceLines does.
 *
 * Only the AVM1 trace comparisons use it. The ActionScript 3 Replay (src/verify/edge/replayRunner.ts) keeps
 * splitTraceLines(formatTraceCall(args)), which gives no line for `trace("")`: no reference with an AS3
 * `trace("")` was at hand to show what Flash Player prints there, so the AS3 results are left as they are.
 */
export function traceCallLines(args: readonly unknown[]): string[] {
  return formatTraceCall(args)
    .split('\n')
    .map((p) => (p.endsWith('\r') ? p.slice(0, -1) : p));
}

/**
 * Split text on `\n`, remove one trailing `\r` per line, and drop the final
 * empty element a terminating newline produces. Empty text gives no lines.
 */
export function splitTraceLines(text: string): string[] {
  const parts = text.split('\n');
  if (parts.length > 0 && parts[parts.length - 1] === '') parts.pop();
  return parts.map((p) => (p.endsWith('\r') ? p.slice(0, -1) : p));
}
