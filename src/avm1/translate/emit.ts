// AS1/2 syntax tree -> the TypeScript body of one function `(self, s, rt) => void` (contract point 2).
// Pure and deterministic. Rules of the contract:
//   - a free identifier `x` is `s.x` (read and write); a `var` inside a function body is a TypeScript local;
//     a top-level `var` of a timeline script is `s.x`;
//   - `this` is `self` at the top level and the function's own `this` inside a function literal;
//   - member reads use `?.`, calls `?.()`;
//   - writes through a member, `delete`, `typeof`, `instanceof`, `new`, `for..in`, `with`, `+`, `==`, `<`
//     (and `>`, `<=`, `>=` built from `<`), number and boolean conversions and function literals go through `rt`.
// Internal names start with `$` (an AVM1 local that does so is renamed), so they never meet a translated name.
import type { Avm1Limit, Avm1Problem } from '../types';
import type { ClassFile, ClassMember, Expr, ForInit, Stmt } from './ast';
import { mangleEscapedName } from '../../convert/ffdecNames';

const JS_IDENT = /^[A-Za-z_$][\w$]*$/;

/** Words a TypeScript local may not be called. An AVM1 local of that name gets a `_` suffix. */
const TS_RESERVED = new Set([
  'break', 'case', 'catch', 'class', 'const', 'continue', 'debugger', 'default', 'delete', 'do', 'else', 'enum', 'export',
  'extends', 'false', 'finally', 'for', 'function', 'if', 'import', 'in', 'instanceof', 'new', 'null', 'return', 'super',
  'switch', 'this', 'throw', 'true', 'try', 'typeof', 'var', 'void', 'while', 'with', 'implements', 'interface', 'let',
  'package', 'private', 'protected', 'public', 'static', 'yield', 'await', 'arguments', 'eval', 'undefined', 'NaN',
  'Infinity', 'self', 's', 'rt', 'any', 'unknown', 'never', 'object', 'string', 'number', 'boolean', 'symbol', 'type',
  'as', 'is', 'keyof', 'readonly', 'declare', 'namespace', 'module', 'abstract', 'async', 'get', 'set', 'of', 'from',
]);

/** Timeline functions that act on the current target; inside `with` they are looked up through the with object. */
const TIMELINE_FUNCTIONS = new Set(['stop', 'play', 'gotoAndStop', 'gotoAndPlay', 'nextFrame', 'prevFrame']);

/**
 * True for a timeline call the compiler writes as a plain SWF action: no argument for play, stop, nextFrame and
 * prevFrame; one number or string literal for gotoAndStop and gotoAndPlay (GotoFrame, GotoLabel). A computed frame is
 * GotoFrame2, a different action (tell_target_invalid: `gotoAndPlay(n)` in a failed tellTarget moves the root).
 */
function isTargetAction(name: string, args: readonly Expr[]): boolean {
  if (name === 'gotoAndStop' || name === 'gotoAndPlay') return args.length === 1 && (args[0]!.type === 'Num' || args[0]!.type === 'Str');
  return TIMELINE_FUNCTIONS.has(name) && args.length === 0;
}

/** Global functions whose effect leaves the movie (browser, network, printing): translated as calls, listed as limits. */
// loadVariables and loadVariablesNum are not here: the runtime reads the project's side files for them (bef909a), and
// a file that is not there is a Named_Limit at run time.
const OUTSIDE_FUNCTIONS = new Set([
  'getURL', 'fscommand', 'loadMovie', 'loadMovieNum', 'unloadMovie', 'unloadMovieNum',
  'print', 'printNum', 'printAsBitmap', 'printAsBitmapNum',
]);


interface ClassInfo {
  statics: Set<string>;
  instance: Set<string>;
  imports: Map<string, string>;
  ownShort: string;
  hasSuper: boolean;
}

interface Ctx {
  /** Scope variable for free names: `s`, or the with-scope `$wN`. */
  scope: string;
  /** What `this` is: `self` at the top level, `this` in a function. */
  self: string;
  inFunction: boolean;
  /** AVM1 locals of the enclosing functions (innermost last): AS name -> TS name. */
  locals: Array<Map<string, string>>;
  /** Block-scoped catch parameters. */
  cls: ClassInfo | null;
  isStaticMethod: boolean;
  isCtor: boolean;
  /** Directly inside an instance method of a class: a bare instance member name means `this.name`. */
  memberThis: boolean;
  /** Name of the AVM1 `arguments` array of the innermost function, when it uses one. */
  argsName: string | null;
  /** The scope is a tellTarget's: timeline calls in it act on the target, as AVM1 does. */
  tellTarget?: true;
  shared: Shared;
}

interface Shared {
  problems: Avm1Problem[];
  limits: Avm1Limit[];
  counter: number;
}

export class Emitter {
  readonly shared: Shared = { problems: [], limits: [], counter: 0 };

  /** `classNames`: the AS2 classes of the file (see Avm1TranslateOptions.classNames). */
  constructor(private readonly classNames: ReadonlySet<string> = new Set()) {}

  /** The dotted name of a callee made of plain names (`a.b.C`), or null. */
  private pathOf(e: Expr): string | null {
    if (e.type === 'Ident') return e.name;
    if (e.type === 'Member') {
      const base = this.pathOf(e.object);
      return base === null ? null : `${base}.${e.prop}`;
    }
    return null;
  }

  problem(construct: string, line: number, text: string): void {
    this.shared.problems.push({ construct, line, text });
  }
  limit(construct: string, line: number, text: string): void {
    if (!this.shared.limits.some((l) => l.construct === construct && l.line === line)) this.shared.limits.push({ construct, line, text });
  }
  fresh(prefix: string): string {
    this.shared.counter++;
    return `$${prefix}${this.shared.counter}`;
  }

  topCtx(): Ctx {
    return { scope: 's', self: 'self', inFunction: false, locals: [], cls: null, isStaticMethod: false, isCtor: false, memberThis: false, argsName: null, shared: this.shared };
  }

  // ---------------------------------------------------------------- names
  localName(ctx: Ctx, name: string): string | null {
    for (let i = ctx.locals.length - 1; i >= 0; i--) {
      const ts = ctx.locals[i].get(name);
      if (ts !== undefined) return ts;
    }
    return null;
  }

  tsLocal(name: string, line: number): string {
    // A name FFDec escaped (§case §) is no identifier; its local gets the mangled form.
    if (!JS_IDENT.test(name) && name !== '') name = mangleEscapedName(name);
    if (!JS_IDENT.test(name)) {
      this.problem('identifier', line, `the name ${JSON.stringify(name)} is not a TypeScript identifier`);
      return '$bad';
    }
    return TS_RESERVED.has(name) || name.startsWith('$') ? `${name}_` : name;
  }

  prop(obj: string, name: string, optional: boolean): string {
    if (JS_IDENT.test(name)) return `${obj}${optional ? '?.' : '.'}${name}`;
    return `${obj}${optional ? '?.' : ''}[${JSON.stringify(name)}]`;
  }

  /** A read of a free name. */
  freeRead(ctx: Ctx, name: string, line: number): string {
    if (name === 'newline') return '"\\n"';
    if (name === 'NaN') return 'NaN';
    if (name === 'Infinity') return 'Infinity';
    if (name === 'arguments' && ctx.inFunction) return ctx.argsName ?? '(arguments as any)';
    const c = ctx.cls;
    if (c !== null) {
      if (c.statics.has(name)) return this.prop('$C', name, false);
      if (ctx.memberThis && c.instance.has(name)) return this.prop('this', name, true);
      if (name === c.ownShort) return '$C';
      const q = c.imports.get(name);
      if (q !== undefined) return this.qualified(q);
    }
    void line;
    return this.prop(ctx.scope, name, false);
  }

  /** `$g.a?.b?.C` for a qualified class name. */
  qualified(q: string): string {
    const parts = q.split('.');
    let out = '$g';
    parts.forEach((p, i) => {
      out = this.prop(out, p, i > 0);
    });
    return out;
  }

  // ---------------------------------------------------------------- expression kinds
  isNumeric(e: Expr): boolean {
    if (e.type === 'Num' || e.type === 'Update') return true;
    if (e.type === 'Unary') return e.op === '-' || e.op === '~' || e.op === '+';
    if (e.type === 'Binary') return ['-', '*', '/', '%', '&', '|', '^', '<<', '>>', '>>>'].includes(e.op);
    if (e.type === 'Ident') return e.name === 'NaN' || e.name === 'Infinity';
    return false;
  }

  isBooleanExpr(e: Expr): boolean {
    if (e.type === 'Bool') return true;
    if (e.type === 'Unary') return e.op === '!';
    if (e.type === 'Binary') return ['==', '!=', '===', '!==', '<', '>', '<=', '>=', 'instanceof', 'eq', 'ne', 'lt', 'gt', 'le', 'ge'].includes(e.op);
    return false;
  }

  /** Reading it twice has no effect and gives the same value (literals, locals, this). */
  isPure(ctx: Ctx, e: Expr): boolean {
    switch (e.type) {
      case 'Num': case 'Str': case 'Bool': case 'Null': case 'Undefined': case 'This':
        return true;
      case 'Ident':
        return this.localName(ctx, e.name) !== null || e.name === 'NaN' || e.name === 'Infinity' || e.name === 'newline';
      default:
        return false;
    }
  }

  /** Computing it has no effect, so its place in an evaluation order does not matter. */
  orderFree(e: Expr): boolean {
    switch (e.type) {
      case 'Num': case 'Str': case 'Bool': case 'Null': case 'Undefined': case 'This': case 'Func': case 'Ident':
        return true;
      case 'Array':
        return e.elements.every((x) => this.orderFree(x));
      case 'Object':
        return e.props.every((p) => this.orderFree(p.value));
      case 'Unary':
        return (e.op === '-' || e.op === '!') && (e.arg.type === 'Num' || e.arg.type === 'Bool');
      default:
        return false;
    }
  }

  isLiteral(e: Expr): boolean {
    return ['Num', 'Str', 'Bool', 'Null', 'Undefined', 'Array', 'Object', 'Func'].includes(e.type);
  }

  // ---------------------------------------------------------------- expressions
  num(ctx: Ctx, e: Expr): string {
    const code = this.expr(ctx, e);
    return this.isNumeric(e) ? code : `rt.toNumber(${code})`;
  }

  cond(ctx: Ctx, e: Expr): string {
    if (e.type === 'Logical') return `(${this.cond(ctx, e.left)} ${e.op} ${this.cond(ctx, e.right)})`;
    const code = this.expr(ctx, e);
    return this.isBooleanExpr(e) ? code : `rt.toBoolean(${code})`;
  }

  /** An operand of `===` or a switch value: literals and computed values as `any`, so TypeScript does not reject the comparison. */
  loose(ctx: Ctx, e: Expr): string {
    const code = this.expr(ctx, e);
    return this.isLiteral(e) || this.isNumeric(e) || this.isBooleanExpr(e) || e.type === 'Logical' ? `(${code} as any)` : code;
  }

  /** The object of a member access, wrapped so a literal object type-checks. */
  objectOf(ctx: Ctx, e: Expr): string {
    const code = this.expr(ctx, e);
    return this.isLiteral(e) || this.isNumeric(e) || this.isBooleanExpr(e) ? `(${code} as any)` : code;
  }

  args(ctx: Ctx, list: readonly Expr[]): string {
    return list.map((a) => this.expr(ctx, a)).join(', ');
  }

  expr(ctx: Ctx, e: Expr): string {
    switch (e.type) {
      case 'Num': {
        const raw = /^0\d+$/.test(e.raw) ? String(Number(e.raw)) : e.raw;
        return raw;
      }
      case 'Str':
        return JSON.stringify(e.value);
      case 'Bool':
        return e.value ? 'true' : 'false';
      case 'Null':
        return 'null';
      case 'Undefined':
        if (e.emptyPop === true) {
          this.limit('empty-stack-pop', e.line, 'a value is read from an operand stack that holds nothing (FFDec prints §§pop()); it is undefined, as in AVM1');
        }
        return 'undefined';
      case 'This':
        return ctx.self;
      case 'Super':
        this.problem('super-value', e.line, 'super used as a value');
        return 'undefined';
      case 'Ident': {
        const local = this.localName(ctx, e.name);
        return local ?? this.freeRead(ctx, e.name, e.line);
      }
      case 'Array':
        return `[${this.args(ctx, e.elements)}]`;
      case 'Object': {
        const keys = new Set<string>();
        const parts: string[] = [];
        const values: string[] = [];
        for (const p of e.props) {
          if (keys.has(p.key)) this.problem('duplicate-object-key', e.line, `the key ${JSON.stringify(p.key)} appears twice`);
          keys.add(p.key);
          values.push(this.expr(ctx, p.value));
        }
        // InitObject makes the properties from the last to the first, and for..in visits the newest first, so a
        // literal enumerates in its written order (enumerate: "abc", "def"; prototype_enumerate). The values are still
        // computed in written order: directly when computing them has no effect, else through an arrow.
        const key = (k: string): string => (JS_IDENT.test(k) ? k : JSON.stringify(k));
        if (e.props.length <= 1 || e.props.every((p) => this.orderFree(p.value))) {
          for (let i = e.props.length - 1; i >= 0; i--) parts.push(`${key(e.props[i].key)}: ${values[i]}`);
          return parts.length === 0 ? '{}' : `{ ${parts.join(', ')} }`;
        }
        for (let i = e.props.length - 1; i >= 0; i--) parts.push(`${key(e.props[i].key)}: $v[${i}]`);
        return `((...$v: any[]) => ({ ${parts.join(', ')} }))(${values.join(', ')})`;
      }
      case 'Func':
        return this.func(ctx, e.params, e.body, e.line, false, false);
      case 'Member': {
        if (e.object.type === 'Super') return this.superMember(ctx, e.prop, e.line);
        if (e.object.type === 'Ident' && e.object.name === 'arguments' && e.prop === 'caller' && ctx.inFunction && this.localName(ctx, 'arguments') === null) {
          this.problem('arguments-caller', e.line, 'arguments.caller is not translated');
          return 'undefined';
        }
        const obj = this.objectOf(ctx, e.object);
        return this.prop(obj, e.prop, obj !== 'self');
      }
      case 'Index': {
        if (e.object.type === 'Super') {
          this.problem('super-property', e.line, 'super[...] is not translated');
          return 'undefined';
        }
        const obj = this.objectOf(ctx, e.object);
        return `${obj}${obj === 'self' ? '' : '?.'}[${this.expr(ctx, e.index)}]`;
      }
      case 'Call':
        return this.call(ctx, e.callee, e.args, e.line);
      case 'New':
        return `rt.construct(${this.expr(ctx, e.callee)}, [${this.args(ctx, e.args)}])`;
      case 'Unary':
        return this.unary(ctx, e);
      case 'Update':
        return this.update(ctx, e.op, e.prefix, e.arg, true, e.line);
      case 'Binary':
        return this.binary(ctx, e.op, e.left, e.right);
      case 'Logical': {
        const l = this.expr(ctx, e.left);
        const r = this.expr(ctx, e.right);
        // The And / Or actions read both operands and give a boolean, not an operand (logical_ops_swf4: "NaN and NaN"
        // traces 0, the SWF 4 text of false).
        if (e.keyword === true) return `[${l}, ${r}].${e.op === '&&' ? 'every' : 'some'}(($x: any) => rt.toBoolean($x))`;
        if (this.isPure(ctx, e.left)) return e.op === '&&' ? `(rt.toBoolean(${l}) ? ${r} : ${l})` : `(rt.toBoolean(${l}) ? ${l} : ${r})`;
        const t = this.fresh('t');
        return e.op === '&&' ? `((${t}: any) => rt.toBoolean(${t}) ? ${r} : ${t})(${l})` : `((${t}: any) => rt.toBoolean(${t}) ? ${t} : ${r})(${l})`;
      }
      case 'Assign':
        return this.assign(ctx, e.op, e.target, e.value, true, e.line);
      case 'Cond':
        return `(${this.cond(ctx, e.test)} ? ${this.expr(ctx, e.cons)} : ${this.expr(ctx, e.alt)})`;
      case 'Seq':
        return `(${e.exprs.map((x) => this.expr(ctx, x)).join(', ')})`;
    }
  }

  unary(ctx: Ctx, e: Extract<Expr, { type: 'Unary' }>): string {
    switch (e.op) {
      case '!':
        return `!${this.cond(ctx, e.arg)}`;
      case '-':
        return `(-${this.num(ctx, e.arg)})`;
      case '+':
        return this.isNumeric(e.arg) ? this.expr(ctx, e.arg) : `rt.toNumber(${this.expr(ctx, e.arg)})`;
      case '~':
        return `(~${this.num(ctx, e.arg)})`;
      case 'typeof':
        return `rt.typeOf(${this.expr(ctx, e.arg)})`;
      case 'void':
        return `(void ${this.expr(ctx, e.arg)})`;
      case 'delete': {
        const a = e.arg;
        if (a.type === 'Ident') {
          if (this.localName(ctx, a.name) !== null) {
            // AVM1 takes the local out of the activation; here it stays declared and becomes undefined. A later read
            // gives undefined in both, unless the timeline holds the same name (then AVM1 reads that one).
            this.limit('delete-local', e.line, `delete of the local variable ${a.name} sets it to undefined; a timeline variable of the same name is not read after it`);
            return `((${this.localName(ctx, a.name)} = undefined), true)`;
          }
          return `rt.del(${ctx.scope}, ${JSON.stringify(a.name)})`;
        }
        if (a.type === 'Str') return `rt.del(${ctx.scope}, ${JSON.stringify(a.value)})`;
        if (a.type === 'Member' && a.object.type !== 'Super') return `rt.del(${this.expr(ctx, a.object)}, ${JSON.stringify(a.prop)})`;
        if (a.type === 'Index' && a.object.type !== 'Super') return `rt.del(${this.expr(ctx, a.object)}, ${this.expr(ctx, a.index)})`;
        this.problem('delete', e.line, 'delete of something that is not a variable or a property');
        return 'false';
      }
    }
  }

  binary(ctx: Ctx, op: string, left: Expr, right: Expr): string {
    switch (op) {
      case '+':
        return `rt.add(${this.expr(ctx, left)}, ${this.expr(ctx, right)})`;
      case '-': case '*': case '/': case '%': case '&': case '|': case '^': case '<<': case '>>': case '>>>':
        return `(${this.num(ctx, left)} ${op} ${this.num(ctx, right)})`;
      case '==':
        return `rt.eq(${this.expr(ctx, left)}, ${this.expr(ctx, right)})`;
      case '!=':
        return `!rt.eq(${this.expr(ctx, left)}, ${this.expr(ctx, right)})`;
      // StrictEquals is JavaScript's === except that NaN equals NaN (rt.strictEq; strictly_equals).
      case '===':
        return `rt.strictEq(${this.expr(ctx, left)}, ${this.expr(ctx, right)})`;
      case '!==':
        return `!rt.strictEq(${this.expr(ctx, left)}, ${this.expr(ctx, right)})`;
      case '<':
        return `rt.lt(${this.expr(ctx, left)}, ${this.expr(ctx, right)})`;
      case '>=':
        return `!rt.toBoolean(rt.lt(${this.expr(ctx, left)}, ${this.expr(ctx, right)}))`;
      case '>': case '<=': {
        // AVM1 Greater is `right < left`; `<=` is Not(Greater). The left operand is still evaluated first.
        const l = this.expr(ctx, left);
        const r = this.expr(ctx, right);
        const swapped = this.isPure(ctx, left) || this.isPure(ctx, right) ? `rt.lt(${r}, ${l})` : `((${'$l'}: any, ${'$r'}: any) => rt.lt($r, $l))(${l}, ${r})`;
        return op === '>' ? swapped : `!rt.toBoolean(${swapped})`;
      }
      case 'instanceof':
        return `rt.instanceOf(${this.expr(ctx, left)}, ${this.expr(ctx, right)})`;
      // The string actions (FFDec writes them as words): both sides as strings (swf4_actions_bool:
      // "'cats' eq 'cattle'" is false, "'cats' lt 'cattle'" is true).
      case 'add':
        return `(rt.toString(${this.expr(ctx, left)}) + rt.toString(${this.expr(ctx, right)}))`;
      case 'eq': case 'ne': case 'lt': case 'gt': case 'le': case 'ge': {
        const js = { eq: '===', ne: '!==', lt: '<', gt: '>', le: '<=', ge: '>=' }[op];
        return `(rt.toString(${this.expr(ctx, left)}) ${js} rt.toString(${this.expr(ctx, right)}))`;
      }
      default:
        this.problem('operator', left.line, `the operator ${op} is not translated`);
        return 'undefined';
    }
  }

  /** `cur OP value` for a compound assignment; numeric ops convert both sides. */
  compound(ctx: Ctx, op: string, cur: string, value: Expr): string {
    const bin = op.slice(0, -1);
    if (bin === '+') return `rt.add(${cur}, ${this.expr(ctx, value)})`;
    return `(rt.toNumber(${cur}) ${bin} ${this.num(ctx, value)})`;
  }

  /** Where an assignment writes: a simple variable (read and write code) or an object and key. */
  lvalue(ctx: Ctx, target: Expr, line: number): { kind: 'var'; code: string } | { kind: 'member'; obj: string; key: string; objExpr: Expr; keyPure: boolean } | null {
    if (target.type === 'Ident') {
      const local = this.localName(ctx, target.name);
      if (local !== null) return { kind: 'var', code: local };
      if (['NaN', 'Infinity', 'newline'].includes(target.name)) {
        this.problem('assignment', line, `assignment to ${target.name}`);
        return null;
      }
      if (target.name === 'arguments' && ctx.inFunction) {
        this.problem('assignment', line, 'assignment to arguments');
        return null;
      }
      const c = ctx.cls;
      if (c !== null && !c.statics.has(target.name)) {
        if (ctx.memberThis && c.instance.has(target.name)) {
          return { kind: 'member', obj: 'this', key: JSON.stringify(target.name), objExpr: { type: 'This', line }, keyPure: true };
        }
        if (target.name === c.ownShort || c.imports.has(target.name)) {
          this.problem('assignment', line, `assignment to the class name ${target.name}`);
          return null;
        }
      }
      return { kind: 'var', code: this.freeRead(ctx, target.name, line) };
    }
    if (target.type === 'Member' && target.object.type === 'This' && ctx.self === 'self') {
      return { kind: 'var', code: this.prop('self', target.prop, false) };
    }
    if (target.type === 'Member' && target.object.type !== 'Super') {
      return { kind: 'member', obj: this.objectOf(ctx, target.object), key: JSON.stringify(target.prop), objExpr: target.object, keyPure: true };
    }
    if (target.type === 'Index' && target.object.type !== 'Super') {
      return { kind: 'member', obj: this.objectOf(ctx, target.object), key: this.expr(ctx, target.index), objExpr: target.object, keyPure: this.isPure(ctx, target.index) };
    }
    if ((target.type === 'Member' || target.type === 'Index') && target.object.type === 'Super') {
      this.problem('super-property', line, 'assignment to a property of super');
      return null;
    }
    this.problem('assignment', line, 'assignment to something that is not a variable or a property');
    return null;
  }

  assign(ctx: Ctx, op: string, target: Expr, value: Expr, used: boolean, line: number): string {
    const lv = this.lvalue(ctx, target, line);
    if (lv === null) return 'undefined';
    if (lv.kind === 'var') {
      const v = op === '=' ? this.expr(ctx, value) : this.compound(ctx, op, lv.code, value);
      return used ? `(${lv.code} = ${v})` : `${lv.code} = ${v}`;
    }
    if (op === '=') {
      const v = this.expr(ctx, value);
      if (!used) return `rt.set(${lv.obj}, ${lv.key}, ${v})`;
      return `((${'$o'}: any, ${'$k'}: any, ${'$v'}: any) => (rt.set($o, $k, $v), $v))(${lv.obj}, ${lv.key}, ${v})`;
    }
    // Compound: the object and key are evaluated once, then read, combined with the value, written.
    if (!used && this.isPure(ctx, lv.objExpr) && lv.keyPure) {
      return `rt.set(${lv.obj}, ${lv.key}, ${this.compound(ctx, op, `${lv.obj}?.[${lv.key}]`, value)})`;
    }
    const inner = this.compound(ctx, op, '$o?.[$k]', value);
    return `((${'$o'}: any, ${'$k'}: any) => { const $v = ${inner}; rt.set($o, $k, $v); return $v; })(${lv.obj}, ${lv.key})`;
  }

  update(ctx: Ctx, op: '++' | '--', prefix: boolean, arg: Expr, used: boolean, line: number): string {
    const lv = this.lvalue(ctx, arg, line);
    if (lv === null) return 'undefined';
    const d = op === '++' ? '+' : '-';
    if (lv.kind === 'var') {
      if (!used || prefix) return `${used ? '(' : ''}${lv.code} = rt.toNumber(${lv.code}) ${d} 1${used ? ')' : ''}`;
      // Postfix value: the old value as it was (AVM1 pushes it before Increment).
      return `((${'$t'}: any) => (${lv.code} = rt.toNumber($t) ${d} 1, $t))(${lv.code})`;
    }
    if (!used && this.isPure(ctx, lv.objExpr) && lv.keyPure) {
      return `rt.set(${lv.obj}, ${lv.key}, rt.toNumber(${lv.obj}?.[${lv.key}]) ${d} 1)`;
    }
    const result = prefix ? '$v' : '$t';
    return `((${'$o'}: any, ${'$k'}: any) => { const $t = $o?.[$k]; const $v = rt.toNumber($t) ${d} 1; rt.set($o, $k, $v); return ${result}; })(${lv.obj}, ${lv.key})`;
  }

  /** A clip named by a target argument: a string literal path is resolved from the scope; any other value is used as the clip. */
  target(ctx: Ctx, e: Expr, fn: string): string | null {
    if (e.type === 'Str') {
      const path = e.value;
      if (path === '') return ctx.self;
      if (!/^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)*$/.test(path)) {
        this.problem('target-path', e.line, `${fn} with the target path ${JSON.stringify(path)}`);
        return null;
      }
      const parts = path.split('.');
      let out = this.prop(ctx.scope, parts[0], false);
      for (const p of parts.slice(1)) out = this.prop(out, p, true);
      return out;
    }
    this.limit('clip-target-expression', e.line, `${fn} with a target that is not a string literal: a value that is a path string at run time is not resolved`);
    return this.objectOf(ctx, e);
  }

  call(ctx: Ctx, callee: Expr, args: readonly Expr[], line: number): string {
    if (callee.type === 'Super') {
      if (!ctx.isCtor || ctx.cls === null || !ctx.cls.hasSuper) {
        this.problem('super-call', line, 'super(...) outside the constructor of a class that extends another');
        return 'undefined';
      }
      return `$sup?.call(this${args.length > 0 ? `, ${this.args(ctx, args)}` : ''})`;
    }
    // An AS2 cast prints as a call of the class (FFDec writes CastOp as `C(value)`): the value or null, never a call.
    const path = args.length === 1 ? this.pathOf(callee) : null;
    const root = callee.type === 'Ident' ? callee.name : null;
    if (path !== null && this.classNames.has(path) && (root === null || this.localName(ctx, root) === null)) {
      return `rt.cast(${this.expr(ctx, callee)}, ${this.expr(ctx, args[0]!)})`;
    }
    if (callee.type === 'Member' && callee.object.type === 'Super') {
      // A class without `extends` has Object as its superclass in AS2: super.m() looks m up on Object.prototype (a
      // method the class does not inherit gives undefined, as in Flash) instead of refusing the class.
      if (ctx.cls !== null && !ctx.cls.hasSuper && !ctx.isStaticMethod && ctx.inFunction) {
        return `${this.prop('s.Object?.prototype', callee.prop, true)}?.call(this${args.length > 0 ? `, ${this.args(ctx, args)}` : ''})`;
      }
      if (ctx.cls === null || !ctx.cls.hasSuper || ctx.isStaticMethod || !ctx.inFunction) {
        this.problem('super-call', line, `super.${callee.prop}(...) outside an instance method of a class that extends another`);
        return 'undefined';
      }
      return `${this.prop('$sup?.prototype', callee.prop, true)}?.call(this${args.length > 0 ? `, ${this.args(ctx, args)}` : ''})`;
    }
    if (callee.type === 'Ident' && this.localName(ctx, callee.name) === null) {
      const name = callee.name;
      if (name === 'eval') return this.evalCall(ctx, args, line);
      if (name === 'set') return this.setCall(ctx, args, line);
      if (name === 'getProperty' || name === 'setProperty') return this.propertyCall(ctx, name, args, line);
      // call(frame) runs a frame's script at once; the runtime resolves the frame ("path:frame", a label or a
      // number) from the scope's clip.
      if (name === 'call') return `${ctx.scope}.call?.(${this.args(ctx, args)})`;
      // The global functions duplicateMovieClip(target, name, depth), removeMovieClip(target) and startDrag(target, ...)
      // stay global calls through the scope, like any free call: the runtime tells the global form from the method form
      // by `this` being the scope, resolves the target (a clip or a path string) at run time and takes off the 16384 the
      // compiler adds to the depth of the global duplicateMovieClip only.
      if (OUTSIDE_FUNCTIONS.has(name)) this.limit(name, line, `${name}(...) is passed to the runtime; what it does there is not checked`);
      // play(), stop(), gotoAndStop(...) and the like are SWF actions, not calls of a name: they act on the current
      // target clip whatever the scope holds, so a clip that is itself named "play" (a start button often is) or a
      // with object does not get in the way. With nothing computed they are Play, Stop, NextFrame, PreviousFrame,
      // GotoFrame and GotoLabel, which do nothing when a tellTarget did not find its target (rt.targetAction); with a
      // computed frame they are GotoFrame2, which then falls back to the root (rt.timelineCall).
      if (TIMELINE_FUNCTIONS.has(name)) {
        const helper = isTargetAction(name, args) ? 'targetAction' : 'timelineCall';
        return `rt.${helper}(${ctx.scope}, ${JSON.stringify(name)}${args.length > 0 ? `, ${this.args(ctx, args)}` : ''})`;
      }
    }
    if (callee.type === 'Member') {
      const obj = this.objectOf(ctx, callee.object);
      return `${this.prop(obj, callee.prop, obj !== 'self')}?.(${this.args(ctx, args)})`;
    }
    if (callee.type === 'Index') {
      const obj = this.objectOf(ctx, callee.object);
      return `${obj}${obj === 'self' ? '' : '?.'}[${this.expr(ctx, callee.index)}]?.(${this.args(ctx, args)})`;
    }
    if (callee.type === 'Str') {
      if (/^[A-Za-z_$][\w$]*$/.test(callee.value)) return this.call(ctx, { type: 'Ident', line, name: callee.value }, args, line);
      // A function name that is a path ("../:play"): CallFunction resolves it like a variable path (rt.callPath).
      return `rt.callPath(${ctx.scope}, ${JSON.stringify(callee.value)}${args.length > 0 ? `, ${this.args(ctx, args)}` : ''})`;
    }
    const f = this.expr(ctx, callee);
    const wrapped = callee.type === 'Ident' || callee.type === 'Call' ? f : `(${f})`;
    return `${wrapped}?.(${this.args(ctx, args)})`;
  }

  evalCall(ctx: Ctx, args: readonly Expr[], line: number): string {
    const a = args[0];
    if (args.length === 1 && a.type === 'Str' && /^[A-Za-z_$][\w$]*(\.[A-Za-z_$][\w$]*)*$/.test(a.value)) {
      const parts = a.value.split('.');
      let out = this.localName(ctx, parts[0]) ?? this.freeRead(ctx, parts[0], line);
      for (const p of parts.slice(1)) out = this.prop(out, p, true);
      return out;
    }
    if (args.length !== 1) {
      this.problem('eval', line, `eval with ${args.length} arguments`);
      return 'undefined';
    }
    // A computed path is resolved at run time (rt.evalPath). The function's locals are handed over by name, so a
    // path that starts with one finds it, as GetVariable does in the activation.
    const names = new Map<string, string>();
    for (const scope of ctx.locals) for (const [as, ts] of scope) names.set(as, ts);
    const locals = [...names].filter(([as]) => JS_IDENT.test(as)).map(([as, ts]) => `${as}: () => ${ts}`);
    return `rt.evalPath(${ctx.scope}, ${this.expr(ctx, a)}${locals.length > 0 ? `, { ${locals.join(', ')} }` : ''})`;
  }

  setCall(ctx: Ctx, args: readonly Expr[], line: number): string {
    const a = args[0];
    if (args.length === 2 && a.type === 'Str' && /^[A-Za-z_$][\w$]*$/.test(a.value)) {
      return this.assign(ctx, '=', { type: 'Ident', line, name: a.value }, args[1], true, line);
    }
    if (args.length !== 2) {
      this.problem('set', line, `set with ${args.length} arguments`);
      return 'undefined';
    }
    // A computed name is resolved at run time (rt.setPath). It writes the timeline or a clip, never a local of the
    // function: a script that sets one of its own locals by a computed name is not carried over exactly.
    if (ctx.locals.some((m) => m.size > 0)) {
      this.limit('set-computed', line, 'set(...) with a computed name writes the timeline or a clip; a local variable of this function with that name is not changed');
    }
    return `rt.setPath(${ctx.scope}, ${this.expr(ctx, a)}, ${this.expr(ctx, args[1]!)})`;
  }

  propertyCall(ctx: Ctx, name: string, args: readonly Expr[], line: number): string {
    const p = args[1];
    const want = name === 'getProperty' ? 2 : 3;
    if (args.length !== want || p === undefined || p.type !== 'Ident') {
      this.problem(name, line, `${name} with arguments that are not (target, property${name === 'setProperty' ? ', value' : ''})`);
      return 'undefined';
    }
    const t = this.target(ctx, args[0], name);
    if (t === null) return 'undefined';
    if (name === 'getProperty') return this.prop(t, p.name, true);
    return `rt.set(${t}, ${JSON.stringify(p.name)}, ${this.expr(ctx, args[2])})`;
  }

  superMember(ctx: Ctx, prop: string, line: number): string {
    this.problem('super-property', line, `super.${prop} read without a call`);
    void ctx;
    return 'undefined';
  }

  // ---------------------------------------------------------------- functions
  /** Locals of a function body: var names, function declaration names and for..in var names, not inside nested functions. */
  collectLocals(body: readonly Stmt[], into: Set<string>): void {
    const walk = (s: Stmt | null): void => {
      if (s === null) return;
      switch (s.type) {
        case 'Var':
          for (const d of s.decls) into.add(d.name);
          break;
        case 'FuncDecl':
          into.add(s.name);
          break;
        case 'If':
          walk(s.cons);
          walk(s.alt);
          break;
        case 'While': case 'DoWhile': case 'With': case 'TellTarget': case 'FrameLoaded': case 'Labeled':
          walk(s.body);
          break;
        case 'For':
          if (s.init !== null && s.init.type === 'Var') for (const d of s.init.decls) into.add(d.name);
          walk(s.body);
          break;
        case 'ForIn':
          if (s.declared && s.target.type === 'Ident') into.add(s.target.name);
          walk(s.body);
          break;
        case 'Block':
          s.body.forEach(walk);
          break;
        case 'Try':
          s.block.forEach(walk);
          s.handler?.forEach(walk);
          s.finalizer?.forEach(walk);
          break;
        case 'Switch':
          for (const c of s.cases) c.body.forEach(walk);
          break;
        default:
          break;
      }
    };
    body.forEach(walk);
  }

  func(ctx: Ctx, params: readonly string[], body: readonly Stmt[], line: number, isStaticMethod: boolean, isCtor: boolean, method = false, indent = ''): string {
    const map = new Map<string, string>();
    const paramNames: string[] = [];
    for (const p of params) {
      const ts = this.tsLocal(p, line);
      map.set(p, ts);
      paramNames.push(ts);
    }
    const vars = new Set<string>();
    this.collectLocals(body, vars);
    const declared: string[] = [];
    for (const v of [...vars]) {
      if (map.has(v)) continue;
      const ts = this.tsLocal(v, line);
      map.set(v, ts);
      declared.push(ts);
    }
    // AVM1 `arguments` is an Array with `callee`; a function that reads it gets one, built from the JS arguments.
    const usesArgs = !map.has('arguments') && usesArguments(body);
    const fnName = usesArgs ? this.fresh('f') : null;
    const inner: Ctx = {
      ...ctx, self: 'this', inFunction: true, locals: [...ctx.locals, map], isStaticMethod, isCtor,
      memberThis: method && !isStaticMethod, argsName: usesArgs ? '$args' : null,
    };
    const lines: string[] = [];
    if (usesArgs) lines.push(`const $args: any = Array.prototype.slice.call(arguments);`, `$args.callee = ${fnName};`);
    if (declared.length > 0) lines.push(`let ${declared.map((d) => `${d}: any`).join(', ')};`);
    lines.push(...this.stmts(inner, body));
    const head = `function (this: any${paramNames.map((p) => `, ${p}: any`).join('')})`;
    const pad = `${indent}  `;
    const text = lines.length === 0 ? `${head} {}` : `${head} {\n${lines.map((l) => indentLines(l, pad)).join('\n')}\n${indent}}`;
    const made = `rt.fn(self, ${ctx.scope}, ${text})`;
    return fnName === null ? made : `(() => {\n  const ${fnName}: any = ${indentLines(made, '  ').trimStart()};\n  return ${fnName};\n})()`;
  }

  // ---------------------------------------------------------------- statements
  stmts(ctx: Ctx, list: readonly Stmt[]): string[] {
    const out: string[] = [];
    for (const s of list) {
      const code = this.stmt(ctx, s);
      if (code !== '') out.push(code);
    }
    return out;
  }

  /** A statement as text; lines inside are indented relative to the statement's own start. */
  stmt(ctx: Ctx, s: Stmt): string {
    switch (s.type) {
      case 'Empty':
        return '';
      case 'Var': {
        const parts: string[] = [];
        for (const d of s.decls) {
          if (d.init === null) {
            // A top-level `var x;` defines x on the clip as undefined when no scope has it (define_local:
            // hasOwnProperty('prop6') is true after `var prop6;`); one that exists keeps its value.
            if (!ctx.inFunction) {
              const where = ctx.tellTarget === true ? ctx.scope : 's';
              parts.push(`if (!(${JSON.stringify(d.name)} in ${where})) ${this.prop(where, d.name, false)} = undefined;`);
            }
            continue;
          }
          const local = ctx.inFunction ? this.localName(ctx, d.name) : null;
          // A top-level var lives on the clip: the timeline scope `s`, also inside a with; inside a tellTarget, on the
          // target (tell_target_invalid: `var n = 2; gotoAndPlay(n);` in a tellTarget sends the target to frame 2).
          const target = local ?? this.prop(ctx.tellTarget === true ? ctx.scope : 's', d.name, false);
          parts.push(`${target} = ${this.expr(ctx, d.init)};`);
        }
        return parts.join('\n');
      }
      case 'FuncDecl': {
        const local = ctx.inFunction ? this.localName(ctx, s.name) : null;
        const target = local ?? this.prop('s', s.name, false);
        return `${target} = ${this.func(ctx, s.params, s.body, s.line, false, false)};`;
      }
      case 'ExprStmt':
        return `${this.exprStmt(ctx, s.expr)};`;
      case 'If': {
        let out = `if (${this.cond(ctx, s.test)}) ${this.body(ctx, s.cons)}`;
        if (s.alt !== null) out += ` else ${s.alt.type === 'If' ? this.stmt(ctx, s.alt) : this.body(ctx, s.alt)}`;
        return out;
      }
      case 'While':
        return `while (${this.cond(ctx, s.test)}) ${this.body(ctx, s.body)}`;
      case 'DoWhile':
        return `do ${this.body(ctx, s.body)} while (${this.cond(ctx, s.test)});`;
      case 'For': {
        const init = s.init === null ? '' : this.forInit(ctx, s.init);
        const test = s.test === null ? '' : this.cond(ctx, s.test);
        const update = s.update === null ? '' : this.exprStmt(ctx, s.update);
        return `for (${init}; ${test}; ${update}) ${this.body(ctx, s.body)}`;
      }
      case 'ForIn': {
        const k = this.fresh('k');
        const assign = this.assignFromCode(ctx, s.target, k, s.line);
        const inner = this.stmtsOf(ctx, s.body);
        return `for (const ${k} of rt.keys(${this.expr(ctx, s.object)})) {\n${[assign, ...inner].map((l) => indentLines(l, '  ')).join('\n')}\n}`;
      }
      case 'Block':
        return blockText(this.stmts(ctx, s.body));
      case 'Return':
        return s.arg === null ? 'return;' : `return ${this.expr(ctx, s.arg)};`;
      case 'Break':
        return s.label === null ? 'break;' : `break ${s.label};`;
      case 'Continue':
        return s.label === null ? 'continue;' : `continue ${s.label};`;
      case 'Throw':
        return `throw ${this.expr(ctx, s.arg)};`;
      case 'Try': {
        let out = `try ${blockText(this.stmts(ctx, s.block))}`;
        if (s.handler !== null) {
          const name = this.tsLocal(s.param ?? 'e', s.line);
          const map = new Map([[s.param ?? 'e', name]]);
          const inner: Ctx = { ...ctx, locals: [...ctx.locals, map] };
          out += ` catch (${name}: any) ${blockText(this.stmts(inner, s.handler))}`;
        }
        if (s.finalizer !== null) out += ` finally ${blockText(this.stmts(ctx, s.finalizer))}`;
        return out;
      }
      case 'Switch': {
        const lines: string[] = [];
        for (const c of s.cases) {
          lines.push(c.test === null ? 'default:' : `case ${this.loose(ctx, c.test)}:`);
          for (const b of this.stmts(ctx, c.body)) lines.push(indentLines(b, '  '));
        }
        return `switch (${this.loose(ctx, s.disc)}) {\n${lines.map((l) => indentLines(l, '  ')).join('\n')}\n}`;
      }
      case 'TellTarget': {
        // The body's free names and timeline calls go to the target clip (rt.tellTarget resolves it at run time).
        const w = this.fresh('t');
        const inner: Ctx = { ...ctx, scope: w, tellTarget: true };
        const body = this.stmtsOf(inner, s.body);
        return `{\n${[`const ${w} = rt.tellTarget(${ctx.scope}, ${this.expr(ctx, s.target)});`, ...body].map((l) => indentLines(l, '  ')).join('\n')}\n}`;
      }
      case 'FrameLoaded': {
        // WaitForFrame: the body runs when the movie is loaded up to that frame. A converted project is one bundle
        // that holds every frame before any script runs, so the body always runs; the frame is not looked at.
        this.limit('ifFrameLoaded', s.line, 'ifFrameLoaded(...) always runs its body: the converted project holds every frame from the start, so a loading screen that waits for frames is passed at once');
        return `{\n${this.stmtsOf(ctx, s.body).map((l) => indentLines(l, '  ')).join('\n')}\n}`;
      }
      case 'With': {
        const w = this.fresh('w');
        const inner: Ctx = { ...ctx, scope: w };
        const body = this.stmtsOf(inner, s.body);
        // with(undefined) and with(null) skip their body (with: "// with(undefined)" traces nothing); rt.withScope
        // then gives back the scope it was given.
        const guarded = `if (${w} !== ${ctx.scope}) {\n${body.map((l) => indentLines(l, '  ')).join('\n')}\n}`;
        return `{\n${[`const ${w} = rt.withScope(${ctx.scope}, ${this.expr(ctx, s.object)});`, guarded].map((l) => indentLines(l, '  ')).join('\n')}\n}`;
      }
      case 'Labeled':
        return `${s.label}: ${this.stmt(ctx, s.body)}`;
      case 'Unsupported':
        this.problem(s.construct, s.line, s.text);
        return '';
    }
  }

  stmtsOf(ctx: Ctx, s: Stmt): string[] {
    return s.type === 'Block' ? this.stmts(ctx, s.body) : [this.stmt(ctx, s)].filter((x) => x !== '');
  }

  body(ctx: Ctx, s: Stmt): string {
    return blockText(this.stmtsOf(ctx, s));
  }

  forInit(ctx: Ctx, init: ForInit): string {
    if (init.type === 'ExprStmt') return this.exprStmt(ctx, init.expr);
    const parts: string[] = [];
    for (const d of init.decls) {
      if (d.init === null) continue;
      const local = ctx.inFunction ? this.localName(ctx, d.name) : null;
      parts.push(`${local ?? this.prop('s', d.name, false)} = ${this.expr(ctx, d.init)}`);
    }
    return parts.join(', ');
  }

  /** An expression whose value is not used. */
  exprStmt(ctx: Ctx, e: Expr): string {
    if (e.type === 'Assign') return this.assign(ctx, e.op, e.target, e.value, false, e.line);
    if (e.type === 'Update') return this.update(ctx, e.op, e.prefix, e.arg, false, e.line);
    if (e.type === 'Seq') return e.exprs.map((x) => this.exprStmt(ctx, x)).join(', ');
    const code = this.expr(ctx, e);
    // A bare read is kept (it may run a getter); TypeScript needs it to be an expression statement it accepts.
    return e.type === 'Call' || e.type === 'New' ? code : `void ${code}`;
  }

  /** `target = <code>` for a for..in variable. */
  assignFromCode(ctx: Ctx, target: Expr, code: string, line: number): string {
    const lv = this.lvalue(ctx, target, line);
    if (lv === null) return '';
    if (lv.kind === 'var') return `${lv.code} = ${code};`;
    return `rt.set(${lv.obj}, ${lv.key}, ${code});`;
  }

  // ---------------------------------------------------------------- classes
  classBody(file: ClassFile): string[] {
    const d = file.decl;
    const imports = new Map<string, string>();
    for (const i of file.imports) {
      if (i.endsWith('.*')) {
        this.limit('import-wildcard', d.line, `import ${i}: names from it are looked up through the scope chain`);
        continue;
      }
      imports.set(i.split('.').pop() as string, i);
    }
    const parts = d.name.split('.');
    const short = parts[parts.length - 1];
    const info: ClassInfo = {
      statics: new Set(d.members.filter((m) => m.isStatic).map((m) => m.name)),
      instance: new Set(d.members.filter((m) => !m.isStatic).map((m) => m.name)),
      imports,
      ownShort: short,
      hasSuper: d.superName !== null,
    };
    const ctx: Ctx = { ...this.topCtx(), cls: info };
    const out: string[] = ['const $g: any = s._global;'];
    // Package objects, as the AS2 compiler makes them: if (!_global.a) _global.a = new Object();
    let path = '$g';
    for (const p of parts.slice(0, -1)) {
      path = this.prop(path, p, false);
      out.push(`if (!rt.toBoolean(${path})) ${path} = rt.construct(s.Object, []);`);
    }
    const target = this.prop(path, short, false);
    const inner: string[] = [];
    const resolve = (name: string): string => {
      const q = name.includes('.') ? name : (imports.get(name) ?? name);
      return this.qualified(q);
    };
    if (d.isInterface) {
      inner.push(`${target} = rt.fn(self, s, function (this: any) {});`);
      if (d.interfaces.length > 0) inner.push(`rt.implements(${target}, [${d.interfaces.map(resolve).join(', ')}]);`);
      if (d.members.length > 0) this.limit('interface-members', d.line, 'interface members are declarations only and are not translated');
    } else {
      const ctor = d.members.find((m) => m.kind === 'method' && !m.isStatic && m.name === short);
      const ctorCode = ctor === undefined ? 'rt.fn(self, s, function (this: any) {})' : this.func(ctx, ctor.params, ctor.body, ctor.line, false, true, true);
      inner.push(`const $C: any = ${ctorCode};`);
      inner.push(`${target} = $C;`);
      if (d.superName !== null) {
        inner.push(`const $sup: any = ${resolve(d.superName)};`);
        inner.push('rt.extends($C, $sup);');
      }
      if (d.interfaces.length > 0) inner.push(`rt.implements($C, [${d.interfaces.map(resolve).join(', ')}]);`);
      inner.push('const $p: any = $C.prototype;');
      const props = new Map<string, { isStatic: boolean; get: boolean; set: boolean }>();
      for (const m of d.members) {
        if (m === ctor) continue;
        const holder = m.isStatic ? '$C' : '$p';
        if (m.kind === 'var') {
          if (m.init !== null) inner.push(`${this.prop(holder, m.name, false)} = ${this.expr(ctx, m.init)};`);
        } else if (m.kind === 'method') {
          inner.push(`${this.prop(holder, m.name, false)} = ${this.func(ctx, m.params, m.body, m.line, m.isStatic, false, true)};`);
        } else {
          inner.push(`${this.prop(holder, `__${m.kind}__${m.name}`, false)} = ${this.func(ctx, m.params, m.body, m.line, m.isStatic, false, true)};`);
          const key = `${m.isStatic ? 'static' : 'instance'}:${m.name}`;
          const entry = props.get(key) ?? { isStatic: m.isStatic, get: false, set: false };
          entry[m.kind] = true;
          props.set(key, entry);
        }
      }
      for (const [key, p] of props) {
        const name = key.slice(key.indexOf(':') + 1);
        const holder = p.isStatic ? '$C' : '$p';
        // The Flash compiler passes an empty function for a missing getter or setter (read in the bytecode of a real
        // file: `DefineFunction "" 0 {}`, which FFDec prints as null). A null getter would make addProperty fail.
        const empty = 'rt.fn(self, s, function (this: any) {})';
        const getter = p.get ? this.prop(holder, `__get__${name}`, false) : empty;
        const setter = p.set ? this.prop(holder, `__set__${name}`, false) : empty;
        inner.push(`${holder}.addProperty?.(${JSON.stringify(name)}, ${getter}, ${setter});`);
      }
      inner.push('s.ASSetPropFlags?.($p, null, 1);');
    }
    out.push(`if (!rt.toBoolean(${target})) {\n${inner.map((l) => indentLines(l, '  ')).join('\n')}\n}`);
    return out;
  }

  classMemberNames(m: ClassMember): string {
    return m.name;
  }
}

/** True when the statements (not the functions nested in them) read the name `arguments`. */
export function usesArguments(body: readonly Stmt[]): boolean {
  let found = false;
  walkStmts(body, (e) => {
    if (e.type === 'Ident' && e.name === 'arguments') found = true;
  });
  return found;
}

/** Calls visit on every expression of the statements, not entering function literals or declarations. */
export function walkStmts(body: readonly Stmt[], visit: (e: Expr) => void): void {
  const ex = (e: Expr | null): void => {
    if (e === null) return;
    visit(e);
    switch (e.type) {
      case 'Array': e.elements.forEach(ex); break;
      case 'Object': e.props.forEach((p) => ex(p.value)); break;
      case 'Member': ex(e.object); break;
      case 'Index': ex(e.object); ex(e.index); break;
      case 'Call': case 'New': ex(e.callee); e.args.forEach(ex); break;
      case 'Unary': case 'Update': ex(e.arg); break;
      case 'Binary': case 'Logical': ex(e.left); ex(e.right); break;
      case 'Assign': ex(e.target); ex(e.value); break;
      case 'Cond': ex(e.test); ex(e.cons); ex(e.alt); break;
      case 'Seq': e.exprs.forEach(ex); break;
      default: break;
    }
  };
  const st = (s: Stmt | null): void => {
    if (s === null) return;
    switch (s.type) {
      case 'Var': s.decls.forEach((d) => ex(d.init)); break;
      case 'ExprStmt': ex(s.expr); break;
      case 'If': ex(s.test); st(s.cons); st(s.alt); break;
      case 'While': case 'DoWhile': ex(s.test); st(s.body); break;
      case 'For':
        if (s.init !== null) {
          if (s.init.type === 'Var') s.init.decls.forEach((d) => ex(d.init));
          else ex(s.init.expr);
        }
        ex(s.test); ex(s.update); st(s.body);
        break;
      case 'ForIn': ex(s.target); ex(s.object); st(s.body); break;
      case 'Block': s.body.forEach(st); break;
      case 'Return': ex(s.arg); break;
      case 'Throw': ex(s.arg); break;
      case 'Try': s.block.forEach(st); s.handler?.forEach(st); s.finalizer?.forEach(st); break;
      case 'Switch': ex(s.disc); s.cases.forEach((c) => { ex(c.test); c.body.forEach(st); }); break;
      case 'With': ex(s.object); st(s.body); break;
      case 'TellTarget': ex(s.target); st(s.body); break;
      case 'FrameLoaded': s.args.forEach(ex); st(s.body); break;
      case 'Labeled': st(s.body); break;
      default: break;
    }
  };
  body.forEach(st);
}

export function indentLines(text: string, pad: string): string {
  return text
    .split('\n')
    .map((l) => (l === '' ? l : pad + l))
    .join('\n');
}

function blockText(lines: readonly string[]): string {
  if (lines.length === 0) return '{}';
  return `{\n${lines.map((l) => indentLines(l, '  ')).join('\n')}\n}`;
}
