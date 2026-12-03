// Typing into input text fields (DefineEditText without readOnly, or a field a script made with type "input"). The
// Player focuses an input field on a mouse press over it and when a script sets stage.focus to it, and takes the focus
// away on a press anywhere else; the page sends the characters and editing keys of the keyboard here. The caret is
// always at the end of the text: there is no selection and no caret movement (Named_Limit text-input-caret).
// maxChars and restrict of the field are applied to what is typed.
import { namedLimit } from '../shim/errorSink';
import { TextField } from '../shim/TextField';

export type EditKey = 'Backspace' | 'Enter';

export class TextInput {
  private field: TextField | null = null;

  /** Called after each edit with the field whose text changed (the AVM1 runtime writes its VARIABLE). */
  onEdited: ((f: TextField) => void) | null = null;

  /** The focused input field, or null. */
  get focused(): TextField | null {
    if (this.field !== null && this.field.stage === null) this.focus(null);
    return this.field;
  }

  /** Focuses `f` when it is an input field, else takes the focus away. */
  focus(f: TextField | null): void {
    const next = f !== null && f._input ? f : null;
    if (next === this.field) return;
    if (this.field !== null) this.field._caret = false;
    this.field = next;
    if (next !== null) {
      next._caret = true;
      namedLimit('text-input-caret', 'typing goes to the end of an input field: no selection and no caret keys');
    }
  }

  /** Types `text` at the end of the focused field; nothing without a focus. A line end is typed only when multiline. */
  type(text: string): void {
    const f = this.focused;
    if (f === null || text === '') return;
    const kept = f._multiline ? text.replace(/\r\n?|\n/g, '\r') : text.replace(/[\r\n]/g, '');
    let allowed = Array.from(kept).filter((ch) => ch === '\r' || allowedBy(f.restrict, ch));
    // maxChars counts characters of the whole text; 0 means no limit.
    const max = Number.isFinite(f.maxChars) && f.maxChars > 0 ? Math.trunc(f.maxChars) : 0;
    if (max > 0) allowed = allowed.slice(0, Math.max(0, max - Array.from(f.text).length));
    if (allowed.length === 0) return;
    this.edit(f, f.text + allowed.join(''));
  }

  /** Backspace removes the last character; Enter adds a line end to a multiline field. */
  key(k: EditKey): void {
    const f = this.focused;
    if (f === null) return;
    if (k === 'Backspace') {
      if (f.text !== '') this.edit(f, Array.from(f.text).slice(0, -1).join(''));
    } else if (f._multiline) this.edit(f, f.text + '\r');
  }

  private edit(f: TextField, text: string): void {
    f.text = text;
    this.onEdited?.(f);
  }
}

/**
 * TextField.restrict: null allows every character and "" allows none. Else the string lists characters and ranges
 * (`a-z`); after a `^` the characters that follow are refused, after the next `^` allowed again; `\\` takes the next
 * character as itself. A string that starts with `^` allows everything it does not refuse. Rules from the AS3
 * documentation; not measured.
 */
export function allowedBy(restrict: string | null | undefined, ch: string): boolean {
  if (restrict === null || restrict === undefined) return true;
  const chars = Array.from(String(restrict));
  if (chars.length === 0) return false;
  let allowing = true;
  let result = chars[0] === '^';
  const code = ch.codePointAt(0)!;
  let i = 0;
  const take = (): number | null => {
    if (i >= chars.length) return null;
    if (chars[i] === '\\' && i + 1 < chars.length) i++;
    return chars[i++]!.codePointAt(0)!;
  };
  while (i < chars.length) {
    if (chars[i] === '^') {
      allowing = !allowing;
      i++;
      continue;
    }
    const from = take()!;
    let to = from;
    if (chars[i] === '-' && i + 1 < chars.length) {
      i++;
      to = take()!;
    }
    if (code >= Math.min(from, to) && code <= Math.max(from, to)) result = allowing;
  }
  return result;
}

/** True for a pointer target that an input field takes the focus from. */
export function isInputField(o: unknown): o is TextField {
  return o instanceof TextField && o._input;
}
