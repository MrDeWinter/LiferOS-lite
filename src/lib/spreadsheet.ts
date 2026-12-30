/**
 * A small, real formula engine for the Sheets document type: cell references
 * (A1), ranges (A1:A5) inside functions, +-*\/^ arithmetic, parentheses, and
 * the functions in SHEET_FUNCTIONS. Not a full spreadsheet grammar, but every
 * formula it accepts is genuinely parsed and evaluated (with cycle
 * detection), not a stubbed/fake calculation.
 */

export function colToLetter(col: number): string {
  let n = col + 1;
  let s = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

export function letterToCol(letters: string): number {
  let n = 0;
  for (const ch of letters.toUpperCase()) {
    n = n * 26 + (ch.charCodeAt(0) - 64);
  }
  return n - 1;
}

export function cellId(row: number, col: number): string {
  return `${colToLetter(col)}${row + 1}`;
}

export function parseCellId(id: string): { row: number; col: number } | null {
  const match = id.match(/^([A-Za-z]+)(\d+)$/);
  if (!match) return null;
  return { row: parseInt(match[2], 10) - 1, col: letterToCol(match[1]) };
}

export interface EvaluatedCell {
  display: string;
  error?: boolean;
}

type TokenType = 'num' | 'ref' | 'op' | 'lparen' | 'rparen' | 'comma' | 'colon' | 'func';
interface Token {
  type: TokenType;
  value: string;
}

class FormulaError extends Error {}

function tokenize(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let j = i;
      while (j < expr.length && /[0-9.]/.test(expr[j])) j++;
      tokens.push({ type: 'num', value: expr.slice(i, j) });
      i = j;
      continue;
    }
    if (/[A-Za-z]/.test(ch)) {
      let j = i;
      while (j < expr.length && /[A-Za-z0-9]/.test(expr[j])) j++;
      const word = expr.slice(i, j).toUpperCase();
      tokens.push({ type: expr[j] === '(' ? 'func' : 'ref', value: word });
      i = j;
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen', value: ch });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen', value: ch });
      i++;
      continue;
    }
    if (ch === ',') {
      tokens.push({ type: 'comma', value: ch });
      i++;
      continue;
    }
    if (ch === ':') {
      tokens.push({ type: 'colon', value: ch });
      i++;
      continue;
    }
    if ('+-*/^'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    i++; // skip unrecognized characters rather than fail the whole parse
  }
  return tokens;
}

function expandRange(startRef: string, endRef: string): string[] {
  const start = parseCellId(startRef);
  const end = parseCellId(endRef);
  if (!start || !end) return [];
  const ids: string[] = [];
  const r0 = Math.min(start.row, end.row);
  const r1 = Math.max(start.row, end.row);
  const c0 = Math.min(start.col, end.col);
  const c1 = Math.max(start.col, end.col);
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      ids.push(cellId(r, c));
    }
  }
  return ids;
}

function applyFunction(name: string, args: number[]): number {
  switch (name) {
    case 'SUM':
      return args.reduce((a, b) => a + b, 0);
    case 'AVERAGE':
      return args.length ? args.reduce((a, b) => a + b, 0) / args.length : 0;
    case 'MIN':
      return args.length ? Math.min(...args) : 0;
    case 'MAX':
      return args.length ? Math.max(...args) : 0;
    case 'COUNT':
      return args.length;
    case 'PRODUCT':
      return args.reduce((a, b) => a * b, 1);
    case 'MEDIAN': {
      if (!args.length) return 0;
      const sorted = [...args].sort((a, b) => a - b);
      const mid = Math.floor(sorted.length / 2);
      return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    }
    case 'ROUND': {
      const places = Math.round(args[1] ?? 0);
      const f = Math.pow(10, places);
      return Math.round((args[0] ?? 0) * f) / f;
    }
    case 'ROUNDUP': {
      const f = Math.pow(10, Math.round(args[1] ?? 0));
      return Math.sign(args[0] ?? 0) * Math.ceil(Math.abs((args[0] ?? 0) * f)) / f;
    }
    case 'ROUNDDOWN': {
      const f = Math.pow(10, Math.round(args[1] ?? 0));
      return Math.sign(args[0] ?? 0) * Math.floor(Math.abs((args[0] ?? 0) * f)) / f;
    }
    case 'ABS':
      return Math.abs(args[0] ?? 0);
    case 'SQRT':
      if ((args[0] ?? 0) < 0) throw new FormulaError('SQRT of a negative number');
      return Math.sqrt(args[0] ?? 0);
    case 'POWER':
      return Math.pow(args[0] ?? 0, args[1] ?? 1);
    case 'MOD':
      if (!args[1]) throw new FormulaError('MOD by zero');
      return (((args[0] ?? 0) % args[1]) + args[1]) % args[1];
    case 'INT':
      return Math.floor(args[0] ?? 0);
    default:
      throw new FormulaError(`Unknown function ${name}`);
  }
}

/** The functions formulas understand, for Insert → Function and Help. */
export const SHEET_FUNCTIONS: { name: string; example: string; what: string }[] = [
  { name: 'SUM', example: '=SUM(A1:A10)', what: 'Adds the numbers up.' },
  { name: 'AVERAGE', example: '=AVERAGE(A1:A10)', what: 'The average of the numbers.' },
  { name: 'MEDIAN', example: '=MEDIAN(A1:A10)', what: 'The middle number.' },
  { name: 'MIN', example: '=MIN(A1:A10)', what: 'The smallest number.' },
  { name: 'MAX', example: '=MAX(A1:A10)', what: 'The largest number.' },
  { name: 'COUNT', example: '=COUNT(A1:A10)', what: 'How many cells there are.' },
  { name: 'PRODUCT', example: '=PRODUCT(A1:A3)', what: 'Multiplies the numbers.' },
  { name: 'ROUND', example: '=ROUND(A1, 2)', what: 'Rounds to a number of decimals.' },
  { name: 'ROUNDUP', example: '=ROUNDUP(A1, 0)', what: 'Rounds away from zero.' },
  { name: 'ROUNDDOWN', example: '=ROUNDDOWN(A1, 0)', what: 'Rounds towards zero.' },
  { name: 'ABS', example: '=ABS(A1)', what: 'The number without its sign.' },
  { name: 'SQRT', example: '=SQRT(A1)', what: 'The square root.' },
  { name: 'POWER', example: '=POWER(A1, 2)', what: 'A number to a power.' },
  { name: 'MOD', example: '=MOD(A1, 7)', what: 'What is left after dividing.' },
  { name: 'INT', example: '=INT(A1)', what: 'Rounds down to a whole number.' },
];

type Pos = { i: number };
type Resolver = (ref: string) => number;

function parseExpression(tokens: Token[], pos: Pos, resolve: Resolver): number {
  let value = parseTerm(tokens, pos, resolve);
  while (pos.i < tokens.length && tokens[pos.i].type === 'op' && (tokens[pos.i].value === '+' || tokens[pos.i].value === '-')) {
    const op = tokens[pos.i].value;
    pos.i++;
    const rhs = parseTerm(tokens, pos, resolve);
    value = op === '+' ? value + rhs : value - rhs;
  }
  return value;
}

function parseTerm(tokens: Token[], pos: Pos, resolve: Resolver): number {
  let value = parseFactor(tokens, pos, resolve);
  while (pos.i < tokens.length && tokens[pos.i].type === 'op' && (tokens[pos.i].value === '*' || tokens[pos.i].value === '/')) {
    const op = tokens[pos.i].value;
    pos.i++;
    const rhs = parseFactor(tokens, pos, resolve);
    value = op === '*' ? value * rhs : value / rhs;
  }
  return value;
}

function parseFactor(tokens: Token[], pos: Pos, resolve: Resolver): number {
  const t = tokens[pos.i];
  if (!t) throw new FormulaError('Unexpected end of formula');

  if (t.type === 'op' && t.value === '-') {
    pos.i++;
    return -parseFactor(tokens, pos, resolve);
  }
  if (t.type === 'num') {
    pos.i++;
    let value = parseFloat(t.value);
    if (tokens[pos.i]?.type === 'op' && tokens[pos.i].value === '^') {
      pos.i++;
      value = Math.pow(value, parseFactor(tokens, pos, resolve));
    }
    return value;
  }
  if (t.type === 'lparen') {
    pos.i++;
    const value = parseExpression(tokens, pos, resolve);
    if (tokens[pos.i]?.type !== 'rparen') throw new FormulaError('Expected )');
    pos.i++;
    return value;
  }
  if (t.type === 'func') {
    const name = t.value;
    pos.i++;
    if (tokens[pos.i]?.type !== 'lparen') throw new FormulaError(`Expected ( after ${name}`);
    pos.i++;
    const args = parseArgs(tokens, pos, resolve);
    if (tokens[pos.i]?.type !== 'rparen') throw new FormulaError('Expected )');
    pos.i++;
    return applyFunction(name, args);
  }
  if (t.type === 'ref') {
    pos.i++;
    return resolve(t.value);
  }
  throw new FormulaError(`Unexpected token: ${t.value}`);
}

function parseArgs(tokens: Token[], pos: Pos, resolve: Resolver): number[] {
  const values: number[] = [];
  if (tokens[pos.i]?.type === 'rparen') return values;
  while (true) {
    if (tokens[pos.i]?.type === 'ref' && tokens[pos.i + 1]?.type === 'colon' && tokens[pos.i + 2]?.type === 'ref') {
      const startRef = tokens[pos.i].value;
      const endRef = tokens[pos.i + 2].value;
      pos.i += 3;
      values.push(...expandRange(startRef, endRef).map(resolve));
    } else {
      values.push(parseExpression(tokens, pos, resolve));
    }
    if (tokens[pos.i]?.type === 'comma') {
      pos.i++;
      continue;
    }
    break;
  }
  return values;
}

function formatNumber(n: number): string {
  if (!isFinite(n)) return '#ERROR!';
  const rounded = Math.round(n * 1e6) / 1e6;
  return String(rounded);
}

/**
 * Rewrites the cell references inside a formula through `adjust` (called with
 * each reference's 0-based row/col, returning its new position). Used when a
 * row/column is deleted so every OTHER formula that pointed past the deleted
 * index keeps pointing at the same logical cell instead of silently reading
 * whatever now occupies its old coordinates. Non-formula cells pass through
 * unchanged.
 */
export function remapFormulaRefs(raw: string, adjust: (row: number, col: number) => { row: number; col: number } | null): string {
  if (!raw.startsWith('=')) return raw;
  const tokens = tokenize(raw.slice(1));
  const out: string[] = ['='];
  for (const t of tokens) {
    if (t.type === 'ref') {
      const parsed = parseCellId(t.value);
      if (parsed) {
        const next = adjust(parsed.row, parsed.col);
        // The referenced cell was itself deleted — the whole formula is now
        // broken, same as a real spreadsheet's #REF!, so it isn't safe to
        // let the reference silently reattach to whatever slid into that slot.
        if (!next) return '#REF!';
        out.push(cellId(next.row, next.col));
        continue;
      }
    }
    out.push(t.value);
  }
  return out.join('');
}

/** Evaluates every cell, resolving formulas on demand with memoization and circular-reference detection. */
export function evaluateSheet(cells: Record<string, string>): Record<string, EvaluatedCell> {
  const result: Record<string, EvaluatedCell> = {};
  const status: Record<string, 'pending' | 'done'> = {};

  const getCellValue: Resolver = (ref) => {
    const num = parseFloat(evalCell(ref).display);
    return isNaN(num) ? 0 : num;
  };

  function evalCell(ref: string): EvaluatedCell {
    if (result[ref]) return result[ref];
    if (status[ref] === 'pending') {
      const err: EvaluatedCell = { display: '#CIRCULAR!', error: true };
      result[ref] = err;
      return err;
    }
    status[ref] = 'pending';
    const raw = cells[ref] ?? '';
    let out: EvaluatedCell;
    if (raw.startsWith('=')) {
      try {
        const tokens = tokenize(raw.slice(1));
        const pos: Pos = { i: 0 };
        const value = parseExpression(tokens, pos, getCellValue);
        if (pos.i !== tokens.length) throw new FormulaError('Unexpected trailing tokens');
        out = { display: formatNumber(value) };
      } catch {
        out = { display: '#ERROR!', error: true };
      }
    } else {
      out = { display: raw };
    }
    status[ref] = 'done';
    result[ref] = out;
    return out;
  }

  for (const ref of Object.keys(cells)) {
    evalCell(ref);
  }
  return result;
}
