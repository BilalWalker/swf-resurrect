// Typing into input text fields (DefineEditText without readOnly). The Player focuses an input field on a mouse
// press over it and takes the focus away on a press anywhere else; the page sends the characters and editing keys of
// the keyboard here. The caret is always at the end of the text: there is no selection, no caret movement, no
// maxChars and no restrict (Named_Limit text-input-caret).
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
      namedLimit('text-input-caret', 'typing goes to the end of an input field: no selection, caret keys, maxChars or restrict');
    }
  }

  /** Types `text` at the end of the focused field; nothing without a focus. A line end is typed only when multiline. */
  type(text: string): void {
    const f = this.focused;
    if (f === null || text === '') return;
    const kept = f._multiline ? text.replace(/\r\n?|\n/g, '\r') : text.replace(/[\r\n]/g, '');
    if (kept === '') return;
    this.edit(f, f.text + kept);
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

/** True for a pointer target that an input field takes the focus from. */
export function isInputField(o: unknown): o is TextField {
  return o instanceof TextField && o._input;
}
