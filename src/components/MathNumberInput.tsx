import React, { useEffect, useRef, useState } from 'react';
import { evaluateMathExpression, formatAdaptiveDecimal, getNumberFormatPreset, hasMathExpression } from '../utils/numberUtils';

type Props = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange'> & {
  value: number | '';
  onValueChange: (value: number | '') => void;
  minValue?: number;
  maxValue?: number;
  /** Optional durable expression owned by the caller. No schema changes for legacy numeric callers. */
  expression?: string;
  onExpressionChange?: (expression: string | undefined) => void;
};

/**
 * Numeric input that also accepts formulas such as 2.4*5, 100/4, 10+2.
 * Invalid non-empty formulas set native HTML validity so forms cannot silently
 * submit the previous numeric value while the user sees an invalid expression.
 */
export const MathNumberInput: React.FC<Props> = ({
  value,
  onValueChange,
  minValue,
  maxValue,
  expression,
  onExpressionChange,
  onBlur,
  onFocus,
  className,
  title,
  ...rest
}) => {
  const [text, setText] = useState(value === '' ? '' : formatAdaptiveDecimal(value));
  const [invalid, setInvalid] = useState(false);
  const focusedRef = useRef(false);
  const editedRef = useRef(false);
  const formulaRef = useRef('');
  const lastValueRef = useRef(value);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (focusedRef.current) return;
    const stored = expression || formulaRef.current;
    // External updates must invalidate a stale local formula rather than hide a new remote value.
    if (value !== lastValueRef.current && stored && evaluateMathExpression(stored) !== value) formulaRef.current = '';
    lastValueRef.current = value;
    setText(value === '' ? '' : formatAdaptiveDecimal(value));
  }, [value, expression]);

  const clamp = (n: number) => {
    let next = n;
    if (typeof minValue === 'number') next = Math.max(minValue, next);
    if (typeof maxValue === 'number') next = Math.min(maxValue, next);
    return next;
  };

  const updateValidity = (raw: string) => {
    const trimmed = raw.trim();
    const parsed = trimmed ? evaluateMathExpression(trimmed) : null;
    const isInvalid = Boolean(trimmed) && (parsed === null || !Number.isFinite(parsed));
    setInvalid(isInvalid);
    inputRef.current?.setCustomValidity(isInvalid ? 'Công thức hoặc số nhập không hợp lệ.' : '');
    return { parsed, isInvalid };
  };

  const commit = () => {
    if (!text.trim()) {
      setInvalid(false);
      inputRef.current?.setCustomValidity('');
      formulaRef.current = '';
      onExpressionChange?.(undefined);
      onValueChange('');
      return;
    }
    const { parsed, isInvalid } = updateValidity(text);
    if (isInvalid || parsed === null || !Number.isFinite(parsed)) return;
    const next = clamp(parsed);
    const original = text.trim();
    const formula = (original.startsWith('=') || original.includes('(') || hasMathExpression(original)) ? original : '';
    formulaRef.current = formula;
    onExpressionChange?.(formula || undefined);
    onValueChange(next);
    setText(formatAdaptiveDecimal(next));
  };

  return (
    <input
      {...rest}
      ref={inputRef}
      type="text"
      inputMode="text"
      value={text}
      aria-invalid={invalid || undefined}
      title={invalid ? 'Công thức không hợp lệ. Ví dụ: 100*5, 1220/3, (50+20)*2' : title}
      className={`${className || ''} ${invalid ? 'border-rose-400 ring-1 ring-rose-300 focus:ring-rose-500' : ''}`.trim()}
      onFocus={(e) => {
        focusedRef.current = true;
        // Render the preserved formula, not the numeric result, while editing.
        const preserved = expression || formulaRef.current;
        if (!invalid) {
          if (preserved && evaluateMathExpression(preserved) === value) setText(preserved);
          else if (value !== '') setText(value.toLocaleString(getNumberFormatPreset() === 'comma_dot' ? 'en-US' : 'vi-VN', { useGrouping: false, maximumSignificantDigits: 21 }));
        }
        onFocus?.(e);
      }}
      onChange={(e) => {
        editedRef.current = true;
        const nextText = e.target.value;
        setText(nextText);
        const { parsed, isInvalid } = updateValidity(nextText);
        if (!isInvalid && parsed !== null && Number.isFinite(parsed)) onValueChange(clamp(parsed));
        else if (!nextText.trim()) onValueChange('');
      }}
      onBlur={(e) => {
        focusedRef.current = false;
        // Focus/blur without an edit must not round or republish an existing number.
        if (editedRef.current) { editedRef.current = false; commit(); }
        else if (!invalid) setText(value === '' ? '' : formatAdaptiveDecimal(value));
        onBlur?.(e);
      }}
    />
  );
};
