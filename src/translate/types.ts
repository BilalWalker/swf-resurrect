/** Type-only definitions shared by the pure Transpiler files. No runtime code. */
import type { FlashApiGapUse } from './flashApiGaps';
import type { MemberTables } from './memberTables';

export type DiagnosticKind = 'unsupported-construct' | 'loose-type' | 'class-omitted' | 'unresolved-identifier' | 'child-field-initialiser' | 'super-argument-field';

/** `line` is 1-based. */
export interface Diagnostic {
  kind: DiagnosticKind;
  line: number;
  message: string;
}

export type SyntaxCheck = (tsText: string) => ReadonlyArray<{ line: number; message: string }>;

export interface TranslateOptions {
  /** AS3-visible names the Shim exports. */
  shimNames: ReadonlySet<string>;
  /** Member tables of every class with a source plus the Shim; absent: built from the file itself. */
  tables?: MemberTables;
  /** Qualified_Name of the class this file declares (path-derived). */
  selfQualified: string;
  /** Qualified_Names of the other classes exported next to this file. */
  siblingClasses: ReadonlySet<string>;
  /**
   * Names of the frame-1 children of the symbol linked to this file's class (design 21.1, D38).
   * A field of the class with one of these names is emitted with `declare`. Absent: the rule is off.
   */
  childNames?: ReadonlySet<string>;
  /** Qualified_Names of imports the file reads through `getDefinitionByName` (import-cycle cut, Requirement 37.3). */
  cuts?: ReadonlySet<string>;
  /**
   * The class is the target of a cut: its module registers it with `registerDefinitions` as soon as it is defined, so
   * a cut read works while modules are still being evaluated (a static initialiser that builds an instance whose
   * field initialiser reads the class through the registry). Requirement 37.3.
   */
  selfRegister?: boolean;
  /**
   * True when two classes are copies: the same source apart from the package line, and no mutable static. A name that
   * wildcard imports leave ambiguous between copies is bound to the first (importPlan). Absent: never.
   */
  sameClassBody?: (a: string, b: string) => boolean;
  /**
   * Some class of the program can make an XML value: it names XML or XMLList, uses E4X syntax or calls describeType.
   * Absent: true.
   */
  programUsesXml?: boolean;
  /** Injected parser (decision D4). */
  syntaxCheck: SyntaxCheck;
}

/** `startLine` and `endLine` are 1-based and inclusive. */
export interface LineSpan {
  startLine: number;
  endLine: number;
  kind: 'translated' | 'structural' | 'dropped' | 'comment' | 'unsupported';
}

export interface ClassInfo {
  name: string;
  /** As written in the source. */
  extendsName: string | null;
  /** Resolved through the import plan; null when the base has no source. */
  extendsQualified: string | null;
  /** lash.utils.Proxy when the class extends it while the Shim has no flash_utils_Proxy (Requirement 20.1). */
  unsupportedBase?: string;
}

export interface TranslateResult {
  /** Name in the package declaration, '' for the unnamed package or no package. */
  packageName: string;
  /** LF line endings, one trailing newline, '' for blank input. */
  text: string;
  /** Sorted by (line, kind, message), UTF-16 code unit order. */
  diagnostics: Diagnostic[];
  /** Sorted by startLine. */
  spans: LineSpan[];
  /** Classes declared in the file (0 or 1 in practice). */
  classes: ClassInfo[];
  /** The generated import lines of 	ext: the Shim line first, then one per planned import. */
  importRecords: ImportRecord[];
  /** The file declares AS3 interfaces and all of them were emitted as a TypeScript interface and a token. */
  interfaceTranslated?: boolean;
  /**
   * Value imports of other classes (the input of the import-cycle analysis), sorted by target.
   * `cuttable` is false when any use is in an extends or implements clause, a static initialiser or top-level code.
   */
  valueImports?: Array<{ target: string; cuttable: boolean }>;
  /** Set (true) only by the D5 fallback: the translated output did not parse and the file is `// AS3:` comments. */
  parseFailed?: true;
  /** Places where a cut import is read through `getDefinitionByName`, sorted by (line, target). */
  cutSites?: Array<{ target: string; line: number }>;
  /** Flash classes and members the Shim and the Flash_API_Table do not cover (Requirement 17.5); absent when none. */
  flashApiGaps?: FlashApiGapUse[];
}

/** One generated import line (design 14.1). */
export interface ImportRecord {
  /** 1-based line of the import in 	ext. */
  line: number;
  kind: 'shim' | 'class';
  /** `import type { ... }`: a cut import whose name is still used in a type position. */
  typeOnly?: boolean;
  names: Array<{ name: string; alias?: string }>;
  /** Qualified_Name of the imported class, for kind class. */
  target?: string;
}
