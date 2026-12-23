import {isInputArithmetic,INPUT_ARITHMETIC_MAX_LENGTH,evaluateInputArithmetic} from './inputArithmetic.ts';


export type RateExpressionPreset='dot_comma'|'comma_dot';
export interface RateExpression {expression?:string;expressionPreset?:RateExpressionPreset}
export interface RateValue extends RateExpression {amount:number|null}
export const rateAmountValid=(amount:unknown):amount is number|null=>amount===null||(typeof amount==='number'&&Number.isSafeInteger(amount)&&amount>=0&&amount<=1_000_000_000_000);

// Apply the saved number format deterministically; permit fractional operands,
// but the final VND amount must be a bounded nonnegative integer.
function parseRateAmount(raw:string,preset:RateExpressionPreset):number|null{
 const en=preset==='comma_dot';
 const token=(s:string)=>{
  if(!(en?/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/:/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d+)?$/).test(s))return null;
  const n=Number(en?s.replace(/,/g,''):s.replace(/\./g,'').replace(',','.'));
  return Number.isFinite(n)&&n<=1_000_000_000_000?n:null;
 };
 const amount=isInputArithmetic(raw)?evaluateInputArithmetic(raw,token):token(raw);
 return rateAmountValid(amount)?amount:null;
}
export function validRateExpression(amount:unknown,expression:unknown,preset:unknown):boolean {
 if(!rateAmountValid(amount))return false;
 if(expression===undefined&&preset===undefined)return true;
 return amount!==null&&typeof expression==='string'&&expression.length>0&&expression.length<=INPUT_ARITHMETIC_MAX_LENGTH&&expression===expression.trim()&&/^[0-9.,=+*/() xX×:÷-]+$/.test(expression)&&isInputArithmetic(expression)&&
  (preset==='dot_comma'||preset==='comma_dot')&&parseRateAmount(expression,preset)===amount;
}
export function rateExpressionFields(rate:RateExpression):RateExpression {
 return rate.expression===undefined?{}:{expression:rate.expression,expressionPreset:rate.expressionPreset};
}
export const rateInput=(rate?:RateValue):string=>rate?.amount==null?'':rate.expression??String(rate.amount);
export const sameRateValue=(a:RateValue,b?:RateValue)=>a.amount===(b?.amount??null)&&a.expression===b?.expression&&a.expressionPreset===b?.expressionPreset;
export function parseChildRateInput(raw:string,preset:RateExpressionPreset,previous?:RateValue):RateValue|undefined{
 const text=raw.trim();
 if(!text)return {amount:null};
 if(text.length>INPUT_ARITHMETIC_MAX_LENGTH||!/^[0-9.,=+*/() xX×:÷-]+$/.test(text))return undefined;
 // A focus/blur cycle or format setting change must never reinterpret the saved formula.
 if(previous?.expression===text&&validRateExpression(previous.amount,previous.expression,previous.expressionPreset))
  return {amount:previous.amount,...rateExpressionFields(previous)};
 const amount=parseRateAmount(text,preset);
 if(amount===null||!rateAmountValid(amount))return undefined;
 return {amount,...(isInputArithmetic(text)?{expression:text,expressionPreset:preset}:{})};
}
