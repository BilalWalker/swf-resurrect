// Recursive-descent parser for the ActionScript 1/2 text that FFDec prints (ECMAScript 3 statements and
// expressions, AS2 type annotations, AS2 class and interface files). Pure. Tokens come from the AS3 tokenizer
// of src/translate, which also fits AS1/2 text. A syntax error throws Avm1ParseError with the line.
import { escapedNamesIn, mangleEscapedName, replaceEscapedNames } from '../../convert/ffdecNames';
import { tokenize } from '../../translate/tokenizer';
import type { Token } from '../../translate/tokenizer';
import type { ClassDecl, ClassFile, ClassMember, Expr, ForInit, Stmt, SwitchCase, VarDecl } from './ast';

export class Avm1ParseError extends Error {
  constructor(readonly construct: string, readonly line: number, readonly text: string) {
    super(`${construct} at line ${line}: ${text}`);
  }
}

const ASSIGN_OPS = new Set(['=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>=', '>>>=']);

/** Binary operators by precedence level, lowest first (ECMAScript 3, without `in`, which AS2 lacks as an operator). */
const BINARY_LEVELS: ReadonlyArray<ReadonlySet<string>> = [
  new Set(['|']),
  new Set(['^']),
  new Set(['&']),
  new Set(['==', '!=', '===', '!==']),
  new Set(['<', '>', '<=', '>=', 'instanceof']),
  new Set(['<<', '>>', '>>>']),
  new Set(['+', '-']),
  new Set(['*', '/', '%']),
];

/** Words FFDec prints for the SWF 4 string and logic actions, with the operator they stand for. */
const WORD_OPS: Readonly<Record<string, string>> = { add: '+', eq: '==', ne: '!=', lt: '<', gt: '>', le: '<=', ge: '>=' };

/**
 * The name an escaped name stands for: FFDec writes `\n \r \t \b \f \\ \§`, `\xHH` and `\uHHHH` inside the section
 * signs (`§\x10!2§` is the character 16 and then `!2`); any other backslash stays as it is.
 */
export function unescapeName(inner: string): string {
  const simple: Readonly<Record<string, string>> = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', '\\': '\\', '§': '§' };
  return inner.replace(/\\(x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|[nrtbf\\§])/g, (_m, e: string) =>
    e.length > 1 ? String.fromCharCode(parseInt(e.slice(1), 16)) : simple[e]);
}

class Parser {
  private pos = 0;
  private readonly toks: Token[];
  /** Escaped names: the token text (mangleEscapedName) to the name itself. */
  private readonly escaped = new Map<string, string>();

  constructor(source: string) {
    // FFDec prints a name that is not an identifier between section signs (`var §\x10!2§ = 3180;`, left by an
    // obfuscator). Each is one token, with the mangled text so it never reads as a keyword; the syntax tree gets the
    // name itself, since AVM1 finds names by their text at run time (`_root["case "]()` calls `function §case §`).
    // `§§push` and the other `§§` forms stay.
    for (const inner of escapedNamesIn(source)) this.escaped.set(mangleEscapedName(inner), unescapeName(inner));
    this.toks = tokenize(replaceEscapedNames(source)).filter((t) => t.kind !== 'comment');
    for (const t of this.toks) {
      if (t.kind === 'bad') throw new Avm1ParseError('syntax', t.line, `unreadable text ${JSON.stringify(t.text.slice(0, 40))}`);
      if (t.kind === 'regex') throw new Avm1ParseError('syntax', t.line, `unexpected ${JSON.stringify(t.text.slice(0, 40))}`);
    }
  }

  // ---- token helpers ----
  peek(o = 0): Token | undefined {
    return this.toks[this.pos + o];
  }
  atEnd(): boolean {
    return this.pos >= this.toks.length;
  }
  line(): number {
    return this.peek()?.line ?? this.toks[this.toks.length - 1]?.endLine ?? 1;
  }
  is(text: string, o = 0): boolean {
    const t = this.peek(o);
    return t !== undefined && (t.kind === 'punct' || t.kind === 'id') && t.text === text;
  }
  isPunct(text: string, o = 0): boolean {
    const t = this.peek(o);
    return t !== undefined && t.kind === 'punct' && t.text === text;
  }
  eat(text: string): boolean {
    if (this.is(text)) {
      this.pos++;
      return true;
    }
    return false;
  }
  expect(text: string): Token {
    const t = this.peek();
    if (t === undefined || t.text !== text || (t.kind !== 'punct' && t.kind !== 'id')) {
      throw new Avm1ParseError('syntax', this.line(), `expected ${text}, found ${t === undefined ? 'end of script' : JSON.stringify(t.text)}`);
    }
    this.pos++;
    return t;
  }
  ident(): string {
    const t = this.peek();
    if (t === undefined || t.kind !== 'id') {
      throw new Avm1ParseError('syntax', this.line(), `expected a name, found ${t === undefined ? 'end of script' : JSON.stringify(t.text)}`);
    }
    this.pos++;
    return this.name(t.text);
  }
  /** The name an identifier token stands for: its text, or the original of an escaped name. */
  name(text: string): string {
    return this.escaped.get(text) ?? text;
  }
  /** `;`, or nothing before `}`, the end, or a token on a later line. */
  semicolon(): void {
    if (this.eat(';')) return;
    const t = this.peek();
    if (t === undefined || this.isPunct('}')) return;
    const prev = this.toks[this.pos - 1];
    if (prev !== undefined && t.line > prev.endLine) return;
    throw new Avm1ParseError('syntax', t.line, `expected ;, found ${JSON.stringify(t.text)}`);
  }
  /** Skips an AS2 type annotation `: Type` or `: a.b.Type` when present. */
  skipType(): void {
    if (!this.isPunct(':')) return;
    this.pos++;
    this.ident();
    while (this.isPunct('.') && this.peek(1)?.kind === 'id') this.pos += 2;
  }
  /** Source text of the tokens from index a to b (exclusive), for a problem. */
  textOf(a: number, b: number): string {
    return this.toks.slice(a, Math.max(a + 1, b)).map((t) => t.text).join(' ').slice(0, 120);
  }

  // ---- programs ----
  program(): Stmt[] {
    const out: Stmt[] = [];
    while (!this.atEnd()) out.push(this.statement());
    return out;
  }

  /** A button or clip event script: `on(...) { body }` or `onClipEvent(...) { body }`, nothing else. */
  eventScript(): Stmt[] {
    if (!(this.is('on') || this.is('onClipEvent'))) throw new Avm1ParseError('event-header', this.line(), 'the script does not start with on(...) or onClipEvent(...)');
    this.pos++;
    this.expect('(');
    let depth = 1;
    while (!this.atEnd() && depth > 0) {
      if (this.isPunct('(')) depth++;
      else if (this.isPunct(')')) depth--;
      this.pos++;
    }
    const body = this.block();
    if (!this.atEnd()) throw new Avm1ParseError('event-header', this.line(), 'more than one event block in one script');
    return body;
  }

  classFile(): ClassFile {
    const imports: string[] = [];
    while (this.is('import')) {
      this.pos++;
      let name = this.ident();
      while (this.eat('.')) name += `.${this.isPunct('*') ? (this.pos++, '*') : this.ident()}`;
      this.semicolon();
      imports.push(name);
    }
    const decl = this.classDecl();
    if (!this.atEnd()) throw new Avm1ParseError('syntax', this.line(), 'text after the class body');
    return { imports, decl };
  }

  qualifiedName(): string {
    let name = this.ident();
    while (this.isPunct('.')) {
      this.pos++;
      name += `.${this.ident()}`;
    }
    return name;
  }

  classDecl(): ClassDecl {
    while (this.is('dynamic') || this.is('intrinsic')) this.pos++;
    const line = this.line();
    const isInterface = this.is('interface');
    if (!isInterface && !this.is('class')) throw new Avm1ParseError('syntax', line, 'expected class or interface');
    this.pos++;
    const name = this.qualifiedName();
    let superName: string | null = null;
    const interfaces: string[] = [];
    if (this.eat('extends')) {
      if (isInterface) {
        interfaces.push(this.qualifiedName());
        while (this.eat(',')) interfaces.push(this.qualifiedName());
      } else superName = this.qualifiedName();
    }
    if (this.eat('implements')) {
      interfaces.push(this.qualifiedName());
      while (this.eat(',')) interfaces.push(this.qualifiedName());
    }
    this.expect('{');
    const members: ClassMember[] = [];
    while (!this.isPunct('}')) {
      if (this.atEnd()) throw new Avm1ParseError('syntax', this.line(), 'class body is not closed');
      members.push(this.classMember());
    }
    this.expect('}');
    return { line, isInterface, name, superName, interfaces, members };
  }

  classMember(): ClassMember {
    let isStatic = false;
    for (;;) {
      if (this.is('static')) isStatic = true;
      else if (!(this.is('public') || this.is('private'))) break;
      this.pos++;
    }
    const line = this.line();
    if (this.eat('var')) {
      const name = this.ident();
      this.skipType();
      const init = this.eat('=') ? this.assignment() : null;
      this.semicolon();
      return { kind: 'var', isStatic, name, line, params: [], body: [], init };
    }
    this.expect('function');
    let kind: ClassMember['kind'] = 'method';
    if ((this.is('get') || this.is('set')) && this.peek(1)?.kind === 'id') {
      kind = this.peek()?.text === 'get' ? 'get' : 'set';
      this.pos++;
    }
    const name = this.ident();
    const params = this.params();
    this.skipType();
    if (this.eat(';')) return { kind, isStatic, name, line, params, body: [], init: null };
    const body = this.block();
    return { kind, isStatic, name, line, params, body, init: null };
  }

  params(): string[] {
    this.expect('(');
    const out: string[] = [];
    if (!this.isPunct(')')) {
      do {
        out.push(this.ident());
        this.skipType();
      } while (this.eat(','));
    }
    this.expect(')');
    return out;
  }

  block(): Stmt[] {
    this.expect('{');
    const out: Stmt[] = [];
    while (!this.isPunct('}')) {
      if (this.atEnd()) throw new Avm1ParseError('syntax', this.line(), 'block is not closed');
      out.push(this.statement());
    }
    this.expect('}');
    return out;
  }

  // ---- statements ----
  statement(): Stmt {
    const t = this.peek();
    if (t === undefined) throw new Avm1ParseError('syntax', this.line(), 'statement expected, found end of script');
    const line = t.line;
    if (t.kind === 'punct') {
      if (t.text === '{') return { type: 'Block', line, body: this.block() };
      if (t.text === ';') {
        this.pos++;
        return { type: 'Empty', line };
      }
    }
    if (t.kind === 'id') {
      // A label: `name:` followed by a statement.
      if (this.isPunct(':', 1) && !['default', 'case'].includes(t.text)) {
        this.pos += 2;
        return { type: 'Labeled', line, label: t.text, body: this.statement() };
      }
      switch (t.text) {
        case 'var': {
          this.pos++;
          const decls = this.varDecls();
          this.semicolon();
          return { type: 'Var', line, decls };
        }
        case 'function':
          if (this.peek(1)?.kind === 'id') {
            this.pos++;
            const name = this.ident();
            const params = this.params();
            this.skipType();
            return { type: 'FuncDecl', line, name, params, body: this.block() };
          }
          break;
        case 'if': {
          this.pos++;
          this.expect('(');
          const test = this.expression();
          this.expect(')');
          const cons = this.statement();
          const alt = this.eat('else') ? this.statement() : null;
          return { type: 'If', line, test, cons, alt };
        }
        case 'while': {
          this.pos++;
          this.expect('(');
          const test = this.expression();
          this.expect(')');
          return { type: 'While', line, test, body: this.statement() };
        }
        case 'do': {
          this.pos++;
          const body = this.statement();
          this.expect('while');
          this.expect('(');
          const test = this.expression();
          this.expect(')');
          this.semicolon();
          return { type: 'DoWhile', line, test, body };
        }
        case 'for':
          return this.forStatement();
        case 'return': {
          this.pos++;
          const next = this.peek();
          const prev = this.toks[this.pos - 1];
          const arg = next === undefined || this.isPunct(';') || this.isPunct('}') || next.line > prev.endLine ? null : this.expression();
          this.semicolon();
          return { type: 'Return', line, arg };
        }
        case 'break':
        case 'continue': {
          this.pos++;
          const next = this.peek();
          const label = next !== undefined && next.kind === 'id' && next.line === line ? this.ident() : null;
          this.semicolon();
          return t.text === 'break' ? { type: 'Break', line, label } : { type: 'Continue', line, label };
        }
        case 'throw': {
          this.pos++;
          const arg = this.expression();
          this.semicolon();
          return { type: 'Throw', line, arg };
        }
        case 'try':
          return this.tryStatement();
        case 'switch':
          return this.switchStatement();
        case 'with': {
          this.pos++;
          this.expect('(');
          const object = this.expression();
          this.expect(')');
          return { type: 'With', line, object, body: this.statement() };
        }
        case 'tellTarget':
          if (this.isPunct('(', 1)) {
            this.pos++;
            this.expect('(');
            const target = this.expression();
            this.expect(')');
            return { type: 'TellTarget', line, target, body: this.statement() };
          }
          break;
        case 'ifFrameLoaded':
          if (this.isPunct('(', 1)) {
            this.pos++;
            this.expect('(');
            const args: Expr[] = [];
            if (!this.isPunct(')')) {
              do args.push(this.assignment());
              while (this.eat(','));
            }
            this.expect(')');
            return { type: 'FrameLoaded', line, args, body: this.statement() };
          }
          break;
        case 'on':
        case 'onClipEvent':
          if (this.isPunct('(', 1)) return this.unsupportedBlock(`${t.text}-inside-script`);
          break;
        case 'class':
        case 'interface':
        case 'import':
          throw new Avm1ParseError(`${t.text}-in-timeline-script`, line, `${t.text} outside a class file`);
      }
    }
    const expr = this.expression();
    this.semicolon();
    return { type: 'ExprStmt', line, expr };
  }

  /** `tellTarget(...) { ... }` and the like: kept as an Unsupported statement with its text. */
  unsupportedBlock(construct: string): Stmt {
    const start = this.pos;
    const line = this.line();
    this.pos++;
    this.expect('(');
    let depth = 1;
    while (!this.atEnd() && depth > 0) {
      if (this.isPunct('(')) depth++;
      else if (this.isPunct(')')) depth--;
      this.pos++;
    }
    if (this.isPunct('{')) this.block();
    else this.statement();
    return { type: 'Unsupported', line, construct, text: this.textOf(start, Math.min(this.pos, start + 12)) };
  }

  varDecls(): VarDecl[] {
    const decls: VarDecl[] = [];
    do {
      const name = this.ident();
      this.skipType();
      decls.push({ name, init: this.eat('=') ? this.assignment() : null });
    } while (this.eat(','));
    return decls;
  }

  forStatement(): Stmt {
    const line = this.line();
    this.expect('for');
    this.expect('(');
    // for (var x in o) / for (x in o) / for (a.b in o)
    const save = this.pos;
    if (this.is('var') && this.peek(1)?.kind === 'id' && this.is('in', 2)) {
      this.pos++;
      const name = this.ident();
      this.expect('in');
      const object = this.expression();
      this.expect(')');
      return { type: 'ForIn', line, declared: true, target: { type: 'Ident', line, name }, object, body: this.statement() };
    }
    if (!this.is('var') && !this.isPunct(';')) {
      const target = this.unaryOrHigher();
      if (this.eat('in')) {
        const object = this.expression();
        this.expect(')');
        return { type: 'ForIn', line, declared: false, target, object, body: this.statement() };
      }
      this.pos = save;
    }
    let init: ForInit | null = null;
    if (this.eat('var')) init = { type: 'Var', line, decls: this.varDecls() };
    else if (!this.isPunct(';')) init = { type: 'ExprStmt', line, expr: this.expression() };
    this.expect(';');
    const test = this.isPunct(';') ? null : this.expression();
    this.expect(';');
    const update = this.isPunct(')') ? null : this.expression();
    this.expect(')');
    return { type: 'For', line, init, test, update, body: this.statement() };
  }

  tryStatement(): Stmt {
    const line = this.line();
    this.expect('try');
    const block = this.block();
    let param: string | null = null;
    let handler: Stmt[] | null = null;
    let finalizer: Stmt[] | null = null;
    if (this.eat('catch')) {
      this.expect('(');
      param = this.ident();
      this.skipType();
      this.expect(')');
      handler = this.block();
      if (this.is('catch')) throw new Avm1ParseError('typed-catch', this.line(), 'more than one catch clause');
    }
    if (this.eat('finally')) finalizer = this.block();
    if (handler === null && finalizer === null) throw new Avm1ParseError('syntax', line, 'try without catch or finally');
    return { type: 'Try', line, block, param, handler, finalizer };
  }

  switchStatement(): Stmt {
    const line = this.line();
    this.expect('switch');
    this.expect('(');
    const disc = this.expression();
    this.expect(')');
    this.expect('{');
    const cases: SwitchCase[] = [];
    while (!this.isPunct('}')) {
      let test: Expr | null = null;
      if (this.eat('case')) test = this.expression();
      else this.expect('default');
      this.expect(':');
      const body: Stmt[] = [];
      while (!this.is('case') && !this.is('default') && !this.isPunct('}')) {
        if (this.atEnd()) throw new Avm1ParseError('syntax', this.line(), 'switch is not closed');
        body.push(this.statement());
      }
      cases.push({ test, body });
    }
    this.expect('}');
    return { type: 'Switch', line, disc, cases };
  }

  // ---- expressions ----
  expression(): Expr {
    const line = this.line();
    const first = this.assignment();
    if (!this.isPunct(',')) return first;
    const exprs = [first];
    while (this.eat(',')) exprs.push(this.assignment());
    return { type: 'Seq', line, exprs };
  }

  assignment(): Expr {
    const line = this.line();
    const left = this.conditional();
    const t = this.peek();
    if (t !== undefined && t.kind === 'punct' && ASSIGN_OPS.has(t.text)) {
      this.pos++;
      const value = this.assignment();
      return { type: 'Assign', line, op: t.text, target: left, value };
    }
    return left;
  }

  conditional(): Expr {
    const line = this.line();
    const test = this.logicalOr();
    if (!this.eat('?')) return test;
    const cons = this.assignment();
    this.expect(':');
    const alt = this.assignment();
    return { type: 'Cond', line, test, cons, alt };
  }

  logicalOr(): Expr {
    let left = this.logicalAnd();
    while (this.isPunct('||') || this.is('or')) {
      const line = this.line();
      // `or` is FFDec's text for the Or action, which gives a boolean (not one of its operands).
      const keyword = this.is('or');
      this.pos++;
      const right = this.logicalAnd();
      left = keyword ? { type: 'Logical', line, op: '||', left, right, keyword: true } : { type: 'Logical', line, op: '||', left, right };
    }
    return left;
  }

  logicalAnd(): Expr {
    let left = this.binary(0);
    while (this.isPunct('&&') || this.is('and')) {
      const line = this.line();
      // `and` is FFDec's text for the And action, which gives a boolean (not one of its operands).
      const keyword = this.is('and');
      this.pos++;
      const right = this.binary(0);
      left = keyword ? { type: 'Logical', line, op: '&&', left, right, keyword: true } : { type: 'Logical', line, op: '&&', left, right };
    }
    return left;
  }

  binaryOp(level: number): string | null {
    const t = this.peek();
    if (t === undefined) return null;
    const ops = BINARY_LEVELS[level];
    if (t.kind === 'punct' && ops.has(t.text)) return t.text;
    if (t.kind === 'id') {
      if (t.text === 'instanceof' && ops.has('instanceof')) return 'instanceof';
      // The word operators are FFDec's text for the string actions (StringAdd, StringEquals, StringLess...): they keep
      // their word, so the emitter compares and joins as strings.
      const word = WORD_OPS[t.text];
      if (word !== undefined && ops.has(word)) return t.text;
    }
    return null;
  }

  binary(level: number): Expr {
    if (level >= BINARY_LEVELS.length) return this.unaryOrHigher();
    let left = this.binary(level + 1);
    for (;;) {
      const op = this.binaryOp(level);
      if (op === null) return left;
      const line = this.line();
      this.pos++;
      left = { type: 'Binary', line, op, left, right: this.binary(level + 1) };
    }
  }

  unaryOrHigher(): Expr {
    const t = this.peek();
    if (t === undefined) throw new Avm1ParseError('syntax', this.line(), 'expression expected, found end of script');
    const line = t.line;
    if (t.kind === 'punct' && (t.text === '!' || t.text === '-' || t.text === '+' || t.text === '~')) {
      this.pos++;
      return { type: 'Unary', line, op: t.text, arg: this.unaryOrHigher() };
    }
    if (t.kind === 'id' && (t.text === 'typeof' || t.text === 'void' || t.text === 'delete' || t.text === 'not')) {
      this.pos++;
      const op = t.text === 'not' ? '!' : t.text;
      return { type: 'Unary', line, op, arg: this.unaryOrHigher() };
    }
    if (t.kind === 'punct' && (t.text === '++' || t.text === '--')) {
      this.pos++;
      return { type: 'Update', line, op: t.text, prefix: true, arg: this.unaryOrHigher() };
    }
    const e = this.postfixCall();
    const n = this.peek();
    const prev = this.toks[this.pos - 1];
    if (n !== undefined && n.kind === 'punct' && (n.text === '++' || n.text === '--') && n.line === prev.endLine) {
      this.pos++;
      return { type: 'Update', line, op: n.text, prefix: false, arg: e };
    }
    return e;
  }

  args(): Expr[] {
    this.expect('(');
    const out: Expr[] = [];
    if (!this.isPunct(')')) {
      do out.push(this.assignment());
      while (this.eat(','));
    }
    this.expect(')');
    return out;
  }

  postfixCall(): Expr {
    let e: Expr;
    if (this.is('new')) {
      const line = this.line();
      this.pos++;
      // new callee(args): the callee is a member expression without calls.
      let callee = this.primary();
      for (;;) {
        if (this.eat('.')) callee = { type: 'Member', line: callee.line, object: callee, prop: this.propName() };
        else if (this.isPunct('[')) {
          this.pos++;
          const index = this.expression();
          this.expect(']');
          callee = { type: 'Index', line: callee.line, object: callee, index };
        } else break;
      }
      const args = this.isPunct('(') ? this.args() : [];
      e = { type: 'New', line, callee, args };
    } else e = this.primary();
    for (;;) {
      if (this.isPunct('.')) {
        this.pos++;
        e = { type: 'Member', line: e.line, object: e, prop: this.propName() };
      } else if (this.isPunct('[')) {
        this.pos++;
        const index = this.expression();
        this.expect(']');
        e = { type: 'Index', line: e.line, object: e, index };
      } else if (this.isPunct('(')) {
        e = { type: 'Call', line: e.line, callee: e, args: this.args() };
      } else return e;
    }
  }

  propName(): string {
    const t = this.peek();
    if (t === undefined || t.kind !== 'id') throw new Avm1ParseError('syntax', this.line(), 'property name expected');
    this.pos++;
    return this.name(t.text);
  }

  primary(): Expr {
    const t = this.peek();
    if (t === undefined) throw new Avm1ParseError('syntax', this.line(), 'expression expected, found end of script');
    const line = t.line;
    if (t.kind === 'num') {
      this.pos++;
      return { type: 'Num', line, raw: t.text };
    }
    if (t.kind === 'str') {
      this.pos++;
      return { type: 'Str', line, value: decodeString(t.text, line) };
    }
    if (t.kind === 'punct') {
      if (t.text === '(') {
        this.pos++;
        const e = this.expression();
        this.expect(')');
        return e;
      }
      if (t.text === '[') {
        this.pos++;
        const elements: Expr[] = [];
        if (!this.isPunct(']')) {
          do elements.push(this.assignment());
          while (this.eat(','));
        }
        this.expect(']');
        return { type: 'Array', line, elements };
      }
      if (t.text === '{') {
        this.pos++;
        const props: Array<{ key: string; value: Expr }> = [];
        if (!this.isPunct('}')) {
          do {
            const k = this.peek();
            if (k === undefined) throw new Avm1ParseError('syntax', line, 'object literal is not closed');
            let key: string;
            if (k.kind === 'id') key = this.name(k.text);
            else if (k.kind === 'str') key = decodeString(k.text, k.line);
            else if (k.kind === 'num') key = String(Number(k.text));
            else throw new Avm1ParseError('syntax', k.line, `object key expected, found ${JSON.stringify(k.text)}`);
            this.pos++;
            this.expect(':');
            props.push({ key, value: this.assignment() });
          } while (this.eat(','));
        }
        this.expect('}');
        return { type: 'Object', line, props };
      }
    }
    if (t.kind === 'id') {
      switch (t.text) {
        case 'this':
          this.pos++;
          return { type: 'This', line };
        case 'super':
          this.pos++;
          return { type: 'Super', line };
        case 'true':
        case 'false':
          this.pos++;
          return { type: 'Bool', line, value: t.text === 'true' };
        case 'null':
          this.pos++;
          return { type: 'Null', line };
        case 'undefined':
          this.pos++;
          return { type: 'Undefined', line };
        case 'function': {
          this.pos++;
          const name = this.peek()?.kind === 'id' ? this.ident() : null;
          const params = this.params();
          this.skipType();
          return { type: 'Func', line, name, params, body: this.block() };
        }
      }
      // `§§pop()` in a script without any `§§push`: nothing in the script put a value on the operand stack, each
      // script starts with an empty one, and a pop from an empty stack gives undefined. A protector wraps every
      // script in `if(!§§pop()) { ... }` this way; the body then always runs. With a push anywhere in the script
      // the stack cannot be followed from the decompiled text, and the script stays untranslated.
      if (t.text === '§§pop' && this.isPunct('(', 1) && this.isPunct(')', 2) && !this.toks.some((x) => x.text === '§§push')) {
        this.pos += 3;
        return { type: 'Undefined', line, emptyPop: true };
      }
      if (t.text.startsWith('§§')) throw new Avm1ParseError('ffdec-stack-op', line, `FFDec could not decompile this part (${t.text})`);
      this.pos++;
      return { type: 'Ident', line, name: this.name(t.text) };
    }
    throw new Avm1ParseError('syntax', line, `unexpected ${JSON.stringify(t.text)}`);
  }
}

/** The value of an ActionScript string literal token (quotes included). */
export function decodeString(raw: string, line: number): string {
  const body = raw.slice(1, -1);
  let out = '';
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c !== '\\') {
      out += c;
      continue;
    }
    const d = body[++i];
    switch (d) {
      case 'n': out += '\n'; break;
      case 'r': out += '\r'; break;
      case 't': out += '\t'; break;
      case 'b': out += '\b'; break;
      case 'f': out += '\f'; break;
      case 'v': out += '\v'; break;
      case 'x': {
        const h = body.slice(i + 1, i + 3);
        if (!/^[0-9a-fA-F]{2}$/.test(h)) throw new Avm1ParseError('syntax', line, `bad escape \\x${h}`);
        out += String.fromCharCode(parseInt(h, 16));
        i += 2;
        break;
      }
      case 'u': {
        const h = body.slice(i + 1, i + 5);
        if (!/^[0-9a-fA-F]{4}$/.test(h)) throw new Avm1ParseError('syntax', line, `bad escape \\u${h}`);
        out += String.fromCharCode(parseInt(h, 16));
        i += 4;
        break;
      }
      case undefined: break;
      default: out += d;
    }
  }
  return out;
}

export function parseProgram(source: string): Stmt[] {
  return new Parser(source).program();
}

export function parseEventScript(source: string): Stmt[] {
  return new Parser(source).eventScript();
}

export function parseClassFile(source: string): ClassFile {
  return new Parser(source).classFile();
}
