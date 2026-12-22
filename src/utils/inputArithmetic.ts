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
