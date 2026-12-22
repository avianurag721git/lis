/**
 * Safe recursive-descent formula parser & evaluator (no eval / new Function).
 * Supports:
 *  - Arithmetic: + - * / ^ (power)
 *  - Comparisons: == != < <= > >=
 *  - Logical: && || !
 *  - Ternary: cond ? a : b
 *  - Functions: pow, min, max, abs, round, sqrt, log, ln, if(cond, a, b)
 *  - Literals: numbers (incl. 1e-7), single/double-quoted strings, true, false, null
 *  - Variables: parameter aliases + patient builtins (AGE, SEX, HEIGHT, WEIGHT)
 */

export type FormulaValue = number | string | boolean | null;
export type FormulaContext = Record<string, FormulaValue | undefined>;

export const BUILTIN_FORMULA_VARS = new Set(["AGE", "SEX", "HEIGHT", "WEIGHT", "null", "true", "false"]);

export const CKD_EPI_2021_EGFR_FORMULA =
  "if(AGE < 18 || (SEX != 'M' && SEX != 'F') || Creatinine <= 0, null, 142 * pow(min(Creatinine / if(SEX == 'F', 0.7, 0.9), 1), if(SEX == 'F', -0.241, -0.302)) * pow(max(Creatinine / if(SEX == 'F', 0.7, 0.9), 1), -1.200) * pow(0.9938, AGE) * if(SEX == 'F', 1.012, 1))";

export const FRIEDEWALD_LDL_FORMULA =
  "if(Triglycerides > 400 || Triglycerides < 0, null, Total_Cholesterol - HDL - (Triglycerides / 5))";

export const INDIRECT_BILIRUBIN_FORMULA =
  "if(Total_Bilirubin < Direct_Bilirubin, null, Total_Bilirubin - Direct_Bilirubin)";

export const GLOBULIN_FORMULA =
  "if(Total_Protein < Albumin, null, Total_Protein - Albumin)";

type TokenType =
  | "NUMBER"
  | "STRING"
  | "IDENT"
  | "OP"
  | "LPAREN"
  | "RPAREN"
  | "COMMA"
  | "QUESTION"
  | "COLON"
  | "EOF";

type Token = {
  type: TokenType;
  value: string;
  pos: number;
};

const FUNCTIONS = new Set(["pow", "min", "max", "abs", "round", "sqrt", "log", "ln", "if"]);

const stripAssignmentPrefix = (formula: string): string => {
  return formula.replace(/^\s*[A-Za-z_][A-Za-z0-9_]*\s*=(?!=)\s*/, "").trim();
};

const tokenize = (input: string): Token[] => {
  const tokens: Token[] = [];
  let i = 0;
  const len = input.length;

  while (i < len) {
    const ch = input[i]!;
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }

    // Number (supports decimals and exponent notation like 1e-7, 2.5E+3)
    if (/\d/.test(ch) || (ch === "." && i + 1 < len && /\d/.test(input[i + 1]!))) {
      const start = i;
      while (i < len && /\d/.test(input[i]!)) i += 1;
      if (i < len && input[i] === ".") {
        i += 1;
        while (i < len && /\d/.test(input[i]!)) i += 1;
      }
      if (i < len && (input[i] === "e" || input[i] === "E")) {
        const expPos = i;
        i += 1;
        if (i < len && (input[i] === "+" || input[i] === "-")) i += 1;
        const digitStart = i;
        while (i < len && /\d/.test(input[i]!)) i += 1;
        if (i === digitStart) {
          throw new Error(`Invalid exponent at position ${expPos}`);
        }
      }
      tokens.push({ type: "NUMBER", value: input.slice(start, i), pos: start });
      continue;
    }

    // String literal
    if (ch === "'" || ch === '"') {
      const quote = ch;
      const start = i;
      i += 1;
      let str = "";
      while (i < len && input[i] !== quote) {
        if (input[i] === "\\" && i + 1 < len) {
          str += input[i + 1]!;
          i += 2;
        } else {
          str += input[i]!;
          i += 1;
        }
      }
      if (i >= len || input[i] !== quote) {
        throw new Error(`Unterminated string literal at position ${start}`);
      }
      i += 1;
      tokens.push({ type: "STRING", value: str, pos: start });
      continue;
    }

    // Identifier
    if (/[A-Za-z_]/.test(ch)) {
      const start = i;
      while (i < len && /[A-Za-z0-9_]/.test(input[i]!)) i += 1;
      tokens.push({ type: "IDENT", value: input.slice(start, i), pos: start });
      continue;
    }

    // Two-char operators
    const two = input.slice(i, i + 2);
    if (["==", "!=", "<=", ">=", "&&", "||"].includes(two)) {
      tokens.push({ type: "OP", value: two, pos: i });
      i += 2;
      continue;
    }

    // Single-char operators & punctuation
    if (["+", "-", "*", "/", "^", "<", ">", "!"].includes(ch)) {
      tokens.push({ type: "OP", value: ch, pos: i });
      i += 1;
      continue;
    }
    if (ch === "(") {
      tokens.push({ type: "LPAREN", value: ch, pos: i });
      i += 1;
      continue;
    }
    if (ch === ")") {
      tokens.push({ type: "RPAREN", value: ch, pos: i });
      i += 1;
      continue;
    }
    if (ch === ",") {
      tokens.push({ type: "COMMA", value: ch, pos: i });
      i += 1;
      continue;
    }
    if (ch === "?") {
      tokens.push({ type: "QUESTION", value: ch, pos: i });
      i += 1;
      continue;
    }
    if (ch === ":") {
      tokens.push({ type: "COLON", value: ch, pos: i });
      i += 1;
      continue;
    }

    throw new Error(`Unexpected character '${ch}' at position ${i}`);
  }

  tokens.push({ type: "EOF", value: "", pos: len });
  return tokens;
};

type AstNode =
  | { kind: "number"; value: number }
  | { kind: "string"; value: string }
  | { kind: "boolean"; value: boolean }
  | { kind: "null" }
  | { kind: "ident"; name: string }
  | { kind: "unary"; op: string; arg: AstNode }
  | { kind: "binary"; op: string; left: AstNode; right: AstNode }
  | { kind: "ternary"; test: AstNode; consequent: AstNode; alternate: AstNode }
  | { kind: "call"; name: string; args: AstNode[] };

class Parser {
  private idx = 0;
  constructor(private readonly tokens: Token[]) {}

  private peek(): Token {
    return this.tokens[this.idx]!;
  }

  private consume(): Token {
    const t = this.tokens[this.idx]!;
    this.idx += 1;
    return t;
  }

  private matchOp(...ops: string[]): string | null {
    const t = this.peek();
    if (t.type === "OP" && ops.includes(t.value)) {
      this.consume();
      return t.value;
    }
    return null;
  }

  parse(): AstNode {
    const node = this.parseTernary();
    if (this.peek().type !== "EOF") {
      throw new Error(`Unexpected token '${this.peek().value}' at position ${this.peek().pos}`);
    }
    return node;
  }

  private parseTernary(): AstNode {
    const test = this.parseOr();
    if (this.peek().type === "QUESTION") {
      this.consume();
      const consequent = this.parseTernary();
      if (this.peek().type !== "COLON") {
        throw new Error(`Expected ':' in ternary expression at position ${this.peek().pos}`);
      }
      this.consume();
      const alternate = this.parseTernary();
      return { kind: "ternary", test, consequent, alternate };
    }
    return test;
  }

  private parseOr(): AstNode {
    let left = this.parseAnd();
    while (this.matchOp("||")) {
      const right = this.parseAnd();
      left = { kind: "binary", op: "||", left, right };
    }
    return left;
  }

  private parseAnd(): AstNode {
    let left = this.parseEquality();
    while (this.matchOp("&&")) {
      const right = this.parseEquality();
      left = { kind: "binary", op: "&&", left, right };
    }
    return left;
  }

  private parseEquality(): AstNode {
    let left = this.parseComparison();
    let op: string | null;
    while ((op = this.matchOp("==", "!="))) {
      const right = this.parseComparison();
      left = { kind: "binary", op, left, right };
    }
    return left;
  }

  private parseComparison(): AstNode {
    let left = this.parseAdditive();
    let op: string | null;
    while ((op = this.matchOp("<", "<=", ">", ">="))) {
      const right = this.parseAdditive();
      left = { kind: "binary", op, left, right };
    }
    return left;
  }

  private parseAdditive(): AstNode {
    let left = this.parseMultiplicative();
    let op: string | null;
    while ((op = this.matchOp("+", "-"))) {
      const right = this.parseMultiplicative();
      left = { kind: "binary", op, left, right };
    }
    return left;
  }

  private parseMultiplicative(): AstNode {
    let left = this.parsePower();
    let op: string | null;
    while ((op = this.matchOp("*", "/"))) {
      const right = this.parsePower();
      left = { kind: "binary", op, left, right };
    }
    return left;
  }

  private parsePower(): AstNode {
    const left = this.parseUnary();
    if (this.matchOp("^")) {
      const right = this.parsePower(); // right-associative
      return { kind: "binary", op: "^", left, right };
    }
    return left;
  }

  private parseUnary(): AstNode {
    const op = this.matchOp("+", "-", "!");
    if (op) {
      return { kind: "unary", op, arg: this.parseUnary() };
    }
    return this.parsePrimary();
  }

  private parsePrimary(): AstNode {
    const t = this.peek();

    if (t.type === "NUMBER") {
      this.consume();
      const num = Number(t.value);
      if (!Number.isFinite(num)) {
        throw new Error(`Invalid number '${t.value}' at position ${t.pos}`);
      }
      return { kind: "number", value: num };
    }

    if (t.type === "STRING") {
      this.consume();
      return { kind: "string", value: t.value };
    }

    if (t.type === "IDENT") {
      this.consume();
      if (t.value === "true") return { kind: "boolean", value: true };
      if (t.value === "false") return { kind: "boolean", value: false };
      if (t.value === "null") return { kind: "null" };

      if (this.peek().type === "LPAREN") {
        const fnName = t.value.toLowerCase();
        if (!FUNCTIONS.has(fnName)) {
          throw new Error(`Unknown function '${t.value}' at position ${t.pos}`);
        }
        this.consume(); // '('
        const args: AstNode[] = [];
        if (this.peek().type !== "RPAREN") {
          args.push(this.parseTernary());
          while (this.peek().type === "COMMA") {
            this.consume();
            args.push(this.parseTernary());
          }
        }
        if (this.peek().type !== "RPAREN") {
          throw new Error(`Expected ')' after arguments to '${t.value}' at position ${this.peek().pos}`);
        }
        this.consume(); // ')'
        return { kind: "call", name: fnName, args };
      }

      return { kind: "ident", name: t.value };
    }

    if (t.type === "LPAREN") {
      this.consume();
      const expr = this.parseTernary();
      if (this.peek().type !== "RPAREN") {
        throw new Error(`Expected ')' at position ${this.peek().pos}`);
      }
      this.consume();
      return expr;
    }

    throw new Error(`Unexpected token '${t.value || t.type}' at position ${t.pos}`);
  }
}

const collectIdents = (node: AstNode, out: Set<string>): void => {
  switch (node.kind) {
    case "ident":
      if (!BUILTIN_FORMULA_VARS.has(node.name)) {
        out.add(node.name);
      }
      return;
    case "unary":
      collectIdents(node.arg, out);
      return;
    case "binary":
      collectIdents(node.left, out);
      collectIdents(node.right, out);
      return;
    case "ternary":
      collectIdents(node.test, out);
      collectIdents(node.consequent, out);
      collectIdents(node.alternate, out);
      return;
    case "call":
      for (const a of node.args) collectIdents(a, out);
      return;
    default:
      return;
  }
};

const toNum = (v: FormulaValue): number | null => {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  return null;
};

const evalAst = (node: AstNode, ctx: FormulaContext): FormulaValue => {
  switch (node.kind) {
    case "number":
      return node.value;
    case "string":
      return node.value;
    case "boolean":
      return node.value;
    case "null":
      return null;
    case "ident": {
      const val = ctx[node.name];
      if (val === undefined) return null;
      return val;
    }
    case "unary": {
      const v = evalAst(node.arg, ctx);
      if (node.op === "!") return !v;
      const n = toNum(v);
      if (n == null) return null;
      return node.op === "-" ? -n : n;
    }
    case "ternary": {
      const cond = evalAst(node.test, ctx);
      return cond ? evalAst(node.consequent, ctx) : evalAst(node.alternate, ctx);
    }
    case "binary": {
      if (node.op === "&&") {
        const l = evalAst(node.left, ctx);
        return Boolean(l) && Boolean(evalAst(node.right, ctx));
      }
      if (node.op === "||") {
        const l = evalAst(node.left, ctx);
        return Boolean(l) || Boolean(evalAst(node.right, ctx));
      }
      const l = evalAst(node.left, ctx);
      const r = evalAst(node.right, ctx);
      if (node.op === "==") return l === r;
      if (node.op === "!=") return l !== r;

      const ln = toNum(l);
      const rn = toNum(r);
      if (ln == null || rn == null) return null;

      switch (node.op) {
        case "+":
          return ln + rn;
        case "-":
          return ln - rn;
        case "*":
          return ln * rn;
        case "/":
          return rn === 0 ? null : ln / rn;
        case "^": {
          const res = Math.pow(ln, rn);
          return Number.isFinite(res) ? res : null;
        }
        case "<":
          return ln < rn;
        case "<=":
          return ln <= rn;
        case ">":
          return ln > rn;
        case ">=":
          return ln >= rn;
        default:
          return null;
      }
    }
    case "call": {
      if (node.name === "if") {
        if (node.args.length !== 3) return null;
        const cond = evalAst(node.args[0]!, ctx);
        return cond ? evalAst(node.args[1]!, ctx) : evalAst(node.args[2]!, ctx);
      }

      const evaluated = node.args.map((a) => evalAst(a, ctx));
      const nums = evaluated.map(toNum);
      if (nums.some((n) => n == null)) return null;
      const validNums = nums as number[];

      switch (node.name) {
        case "pow": {
          if (validNums.length !== 2) return null;
          const res = Math.pow(validNums[0]!, validNums[1]!);
          return Number.isFinite(res) ? res : null;
        }
        case "min":
          return validNums.length > 0 ? Math.min(...validNums) : null;
        case "max":
          return validNums.length > 0 ? Math.max(...validNums) : null;
        case "abs":
          return validNums.length === 1 ? Math.abs(validNums[0]!) : null;
        case "sqrt": {
          if (validNums.length !== 1 || validNums[0]! < 0) return null;
          return Math.sqrt(validNums[0]!);
        }
        case "log": {
          if (validNums.length !== 1 || validNums[0]! <= 0) return null;
          return Math.log10(validNums[0]!);
        }
        case "ln": {
          if (validNums.length !== 1 || validNums[0]! <= 0) return null;
          return Math.log(validNums[0]!);
        }
        case "round": {
          if (validNums.length === 1) return Math.round(validNums[0]!);
          if (validNums.length === 2) {
            const factor = Math.pow(10, validNums[1]!);
            return Math.round(validNums[0]! * factor) / factor;
          }
          return null;
        }
        default:
          return null;
      }
    }
  }
};

export const validateFormulaSyntax = (
  formula: string
): { valid: true; dependencies: string[] } | { valid: false; error: string } => {
  const cleaned = stripAssignmentPrefix(formula);
  if (!cleaned) {
    return { valid: false, error: "Formula is empty" };
  }
  try {
    const tokens = tokenize(cleaned);
    const ast = new Parser(tokens).parse();
    const deps = new Set<string>();
    collectIdents(ast, deps);
    return { valid: true, dependencies: Array.from(deps) };
  } catch (err) {
    return { valid: false, error: err instanceof Error ? err.message : "Invalid formula syntax" };
  }
};

export const extractFormulaDependencies = (formula: string): string[] => {
  const res = validateFormulaSyntax(formula);
  return res.valid ? res.dependencies : [];
};

export const evaluateFormula = (formula: string, values: FormulaContext): number | null => {
  const cleaned = stripAssignmentPrefix(formula);
  if (!cleaned) return null;

  try {
    const tokens = tokenize(cleaned);
    const ast = new Parser(tokens).parse();
    const result = evalAst(ast, values);
    return typeof result === "number" && Number.isFinite(result) ? result : null;
  } catch {
    return null;
  }
};

export const topologicalSortParameters = <
  T extends { id: string; formulaAlias: string; formula: string | null }
>(
  params: T[]
): { sorted: T[]; cycleError?: string } => {
  const byAlias = new Map<string, T>();
  for (const p of params) {
    if (p.formulaAlias) byAlias.set(p.formulaAlias, p);
  }

  const visited = new Set<string>(); // permanently visited
  const visiting = new Set<string>(); // in current DFS stack
  const sorted: T[] = [];
  let cycleError: string | undefined;

  const visit = (p: T): void => {
    if (visited.has(p.id) || cycleError) return;
    if (visiting.has(p.id)) {
      cycleError = `Circular formula dependency involving '${p.formulaAlias}'`;
      return;
    }
    visiting.add(p.id);
    if (p.formula) {
      const deps = extractFormulaDependencies(p.formula);
      for (const depAlias of deps) {
        const depParam = byAlias.get(depAlias);
        if (depParam && depParam.id !== p.id) {
          visit(depParam);
        } else if (depParam && depParam.id === p.id) {
          cycleError = `Formula for '${p.formulaAlias}' cannot reference itself`;
          return;
        }
      }
    }
    visiting.delete(p.id);
    visited.add(p.id);
    sorted.push(p);
  };

  for (const p of params) {
    visit(p);
    if (cycleError) break;
  }

  return cycleError ? { sorted: params, cycleError } : { sorted };
};

export const aliasFromParameterName = (name: string): string => {
  return name
    .replace(/[()]/g, "")
    .replace(/[^A-Za-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/_+/g, "_");
};
