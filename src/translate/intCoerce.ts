// The coercion AVM2 applies when a value is stored into a slot declared int or uint (Core, pure).
// No node:* imports, no regular expressions.

function isDigits(s: string, from: number, hex: boolean): boolean {
  if (from >= s.length) return false;
  for (let k = from; k < s.length; k++) {
    const c = s.charCodeAt(k);
    const dec = c >= 48 && c <= 57;
    const hx = hex && ((c >= 97 && c <= 102) || (c >= 65 && c <= 70));
    if (!dec && !hx) return false;
  }
  return true;
}

/** True when `t` is a decimal or hex integer literal, optionally negative. */
function isIntegerLiteral(t: string): boolean {
  const from = t.startsWith('-') ? 1 : 0;
  if (t.startsWith('0x', from) || t.startsWith('0X', from)) return isDigits(t, from + 2, true);
  return isDigits(t, from, false);
}

/** True when the first `(` of `t` closes at its last character (string literals skipped). */
function balancedOuter(t: string): boolean {
  let depth = 0;
  let quote = '';
  for (let k = 0; k < t.length; k++) {
    const c = t[k];
    if (quote !== '') {
      if (c === '\\') k++;
      else if (c === quote) quote = '';
      continue;
    }
    if (c === '"' || c === "'") quote = c;
    else if (c === '(') depth++;
    else if (c === ')' && --depth === 0) return k === t.length - 1;
  }
  return false;
}

/**
 * `text` (a translated expression) stored into a slot declared int or uint, as AVM2 coerces it: `(text) | 0` or
 * `(text) >>> 0`. Text that already is such a value (an integer literal in range, the result of `int(...)` or
 * `uint(...)`, a value whose own declared type, `valueType`, is the same) is returned as it is. Any other declared
 * type returns the text unchanged.
 */
export function coerceToDeclared(declared: string | null | undefined, text: string, valueType?: string | null): string {
  if (declared !== 'int' && declared !== 'uint') return text;
  // A value of a slot declared the same type already holds a coerced value.
  if (valueType === declared) return text;
  const t = text.trim();
  if (isIntegerLiteral(t)) {
    const v = Number(t);
    if (declared === 'int' ? (v | 0) === v : v >>> 0 === v) return text;
  }
  const op = declared === 'int' ? '| 0' : '>>> 0';
  if (t.startsWith('(') && t.endsWith(` ${op})`) && balancedOuter(t)) return text;
  return isNameChain(t) ? `${t} ${op}` : `(${t}) ${op}`;
}

/** True when `t` is a name or a dotted chain of names (`n`, `this.count`): no parentheses are needed. */
function isNameChain(t: string): boolean {
  if (t === '' || t.startsWith('.') || t.endsWith('.')) return false;
  for (let k = 0; k < t.length; k++) {
    const c = t.charCodeAt(k);
    const ok = (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 36 || c === 46;
    if (!ok) return false;
  }
  const c0 = t.charCodeAt(0);
  return !(c0 >= 48 && c0 <= 57);
}
