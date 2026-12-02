// Syntax tree of the ActionScript 1/2 text that FFDec prints. Pure types. Every node has the 1-based source
// line of its first token, for problems and limits.

export type Expr =
  | { type: 'Ident'; line: number; name: string }
  | { type: 'This'; line: number }
  | { type: 'Super'; line: number }
  | { type: 'Num'; line: number; raw: string }
  | { type: 'Str'; line: number; value: string }
  | { type: 'Bool'; line: number; value: boolean }
  | { type: 'Null'; line: number }
  /**
   * `undefined`. With `emptyPop` it stands for FFDec's `§§pop()` in a script that never pushes: a value taken from
   * an operand stack that holds nothing, which is undefined in AVM1.
   */
  | { type: 'Undefined'; line: number; emptyPop?: true }
  | { type: 'Array'; line: number; elements: Expr[] }
  | { type: 'Object'; line: number; props: Array<{ key: string; value: Expr }> }
  | { type: 'Func'; line: number; name: string | null; params: string[]; body: Stmt[] }
  | { type: 'Member'; line: number; object: Expr; prop: string }
  | { type: 'Index'; line: number; object: Expr; index: Expr }
  | { type: 'Call'; line: number; callee: Expr; args: Expr[] }
  | { type: 'New'; line: number; callee: Expr; args: Expr[] }
  | { type: 'Unary'; line: number; op: '!' | '-' | '+' | '~' | 'typeof' | 'void' | 'delete'; arg: Expr }
  | { type: 'Update'; line: number; op: '++' | '--'; prefix: boolean; arg: Expr }
  | { type: 'Binary'; line: number; op: string; left: Expr; right: Expr }
  | { type: 'Logical'; line: number; op: '&&' | '||'; left: Expr; right: Expr; keyword?: true }
  | { type: 'Assign'; line: number; op: string; target: Expr; value: Expr }
  | { type: 'Cond'; line: number; test: Expr; cons: Expr; alt: Expr }
  | { type: 'Seq'; line: number; exprs: Expr[] };

export type ForInit = { type: 'Var'; line: number; decls: VarDecl[] } | { type: 'ExprStmt'; line: number; expr: Expr };

export interface VarDecl {
  name: string;
  init: Expr | null;
}

export interface SwitchCase {
  test: Expr | null;
  body: Stmt[];
}

export type Stmt =
  | { type: 'Var'; line: number; decls: VarDecl[] }
  | { type: 'FuncDecl'; line: number; name: string; params: string[]; body: Stmt[] }
  | { type: 'ExprStmt'; line: number; expr: Expr }
  | { type: 'If'; line: number; test: Expr; cons: Stmt; alt: Stmt | null }
  | { type: 'While'; line: number; test: Expr; body: Stmt }
  | { type: 'DoWhile'; line: number; test: Expr; body: Stmt }
  | { type: 'For'; line: number; init: ForInit | null; test: Expr | null; update: Expr | null; body: Stmt }
  | { type: 'ForIn'; line: number; declared: boolean; target: Expr; object: Expr; body: Stmt }
  | { type: 'Block'; line: number; body: Stmt[] }
  | { type: 'Return'; line: number; arg: Expr | null }
  | { type: 'Break'; line: number; label: string | null }
  | { type: 'Continue'; line: number; label: string | null }
  | { type: 'Throw'; line: number; arg: Expr }
  | { type: 'Try'; line: number; block: Stmt[]; param: string | null; handler: Stmt[] | null; finalizer: Stmt[] | null }
  | { type: 'Switch'; line: number; disc: Expr; cases: SwitchCase[] }
  | { type: 'With'; line: number; object: Expr; body: Stmt }
  /** `tellTarget(target) { ... }`: the body runs with the target clip as the base of its names and timeline calls. */
  | { type: 'TellTarget'; line: number; target: Expr; body: Stmt }
  /**
   * `ifFrameLoaded(frame) { ... }` (also `ifFrameLoaded(scene, frame)`): the body runs when the movie has loaded up
   * to that frame. `args` are kept for their side effects only; a converted project holds every frame.
   */
  | { type: 'FrameLoaded'; line: number; args: Expr[]; body: Stmt }
  | { type: 'Labeled'; line: number; label: string; body: Stmt }
  | { type: 'Empty'; line: number }
  /** A statement form the translator does not carry over (tellTarget, ifFrameLoaded, an event header inside a body...). */
  | { type: 'Unsupported'; line: number; construct: string; text: string };

export interface ClassMember {
  kind: 'var' | 'method' | 'get' | 'set';
  isStatic: boolean;
  name: string;
  line: number;
  params: string[];
  body: Stmt[];
  init: Expr | null;
}

export interface ClassDecl {
  line: number;
  isInterface: boolean;
  /** Qualified name as written, for example `com.x.Ball`. */
  name: string;
  superName: string | null;
  interfaces: string[];
  members: ClassMember[];
}

/** One AS2 class file: imports, then exactly one class or interface. */
export interface ClassFile {
  imports: string[];
  decl: ClassDecl;
}
