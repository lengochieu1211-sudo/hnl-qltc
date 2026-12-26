/** Bounded arithmetic only; no references, JavaScript or side effects. */
export const INPUT_ARITHMETIC_MAX_LENGTH = 160;
export function isInputArithmetic(text: string): boolean {
  return /^\s*=/.test(text) || /[+\-*/xX×:÷()]/.test(text);
}
export function evaluateInputArithmetic(text: string, parseNumber: (token: string) => number | null): number | null {
  const raw = text.trim();
  if (!raw || raw.length > INPUT_ARITHMETIC_MAX_LENGTH) return null;
  const normalized = raw.replace(/^=/, '').replace(/[xX×]/g, '*').replace(/[:÷]/g, '/');
  if (!/^[0-9.,+\-*/()\s]+$/.test(normalized)) return null;
  const matches = normalized.match(/\d+(?:[.,]\d+)*|[()+\-*/]/g);
  if (!matches || matches.length > 128 || matches.join('') !== normalized.replace(/\s/g, '')) return null;
  let cursor = 0;
  let depth = 0;
  const factor = (): number => {
    if (++depth > 32) throw new Error('expression too deep');
    try {
      const token = matches[cursor++];
      if (token === '+' || token === '-') {
        const value = factor();
        return token === '-' ? -value : value;
      }
      if (token === '(') {
        const value = expression();
        if (matches[cursor++] !== ')') throw new Error('missing closing parenthesis');
        return value;
      }
      if (!token || !/^\d/.test(token)) throw new Error('expected a number');
      const value = parseNumber(token);
      if (value === null) throw new Error('invalid number');
      return value;
    } finally { depth--; }
  };
  const term = (): number => {
    let value = factor();
    while (matches[cursor] === '*' || matches[cursor] === '/') {
      const op = matches[cursor++];
      const right = factor();
      if (op === '/' && right === 0) throw new Error('division by zero');
      value = op === '*' ? value * right : value / right;
      if (!Number.isFinite(value)) throw new Error('overflow');
    }
    return value;
  };
  const expression = (): number => {
    let value = term();
    while (matches[cursor] === '+' || matches[cursor] === '-') {
      const op = matches[cursor++];
      const right = term();
      value = op === '+' ? value + right : value - right;
      if (!Number.isFinite(value)) throw new Error('overflow');
    }
    return value;
  };
  try {
    const result = expression();
    if (cursor !== matches.length || !Number.isFinite(result)) return null;
    return result;
  } catch { return null; }
}

// Currency arithmetic must not round a fractional amount into an integer.
// Keep decimal tokens exact through +, -, *, /; the caller still supplies its
// own locale/token validation and final amount limit.
export function evaluateExactIntegerArithmetic(text: string, decimalToken: (token: string) => string | null): number | null {
  const raw = text.trim();
  if (!raw || raw.length > INPUT_ARITHMETIC_MAX_LENGTH) return null;
  const normalized = raw.replace(/^=/, '').replace(/[xX×]/g, '*').replace(/[:÷]/g, '/');
  if (!/^[0-9.,+\-*/()\s]+$/.test(normalized)) return null;
  const tokens = normalized.match(/\d+(?:[.,]\d+)*|[()+\-*/]/g);
  if (!tokens || tokens.length > 128 || tokens.join('') !== normalized.replace(/\s/g, '')) return null;
  type Rational = [bigint, bigint];
  const abs = (n: bigint) => n < 0n ? -n : n;
  const reduced = (n: bigint, d: bigint): Rational => {
    if (d === 0n) throw new Error('division by zero');
    if (d < 0n) { n = -n; d = -d; }
    let a = abs(n), b = d;
    while (b !== 0n) { const t = a % b; a = b; b = t; }
    return [n / a, d / a];
  };
  const apply = ([a,b]: Rational, op: string, [c,d]: Rational): Rational =>
    op === '+' ? reduced(a*d+c*b,b*d) :
    op === '-' ? reduced(a*d-c*b,b*d) :
    op === '*' ? reduced(a*c,b*d) : reduced(a*d,b*c);
  let cursor = 0, depth = 0;
  const factor = (): Rational => {
    if (++depth > 32) throw new Error('expression too deep');
    try {
      const token = tokens[cursor++];
      if (token === '+' || token === '-') {
        const [n,d] = factor();
        return [token === '-' ? -n : n,d];
      }
      if (token === '(') {
        const value = expression();
        if (tokens[cursor++] !== ')') throw new Error('missing closing parenthesis');
        return value;
      }
      if (!token || !/^\d/.test(token)) throw new Error('expected a number');
      const decimal = decimalToken(token);
      if (decimal === null || !/^\d+(?:\.\d+)?$/.test(decimal)) throw new Error('invalid number');
      const [whole, fraction = ''] = decimal.split('.');
      return reduced(BigInt(whole + fraction), 10n ** BigInt(fraction.length));
    } finally { depth--; }
  };
  const term = (): Rational => {
    let value = factor();
    while (tokens[cursor] === '*' || tokens[cursor] === '/') {
      const op = tokens[cursor++];
      value = apply(value, op, factor());
    }
    return value;
  };
  const expression = (): Rational => {
    let value = term();
    while (tokens[cursor] === '+' || tokens[cursor] === '-') {
      const op = tokens[cursor++];
      value = apply(value, op, term());
    }
    return value;
  };
  try {
    const [n,d] = expression();
    if (cursor !== tokens.length || d !== 1n || abs(n) > BigInt(Number.MAX_SAFE_INTEGER)) return null;
    return Number(n);
  } catch { return null; }
}
