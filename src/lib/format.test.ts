import { describe, it, expect } from 'vitest';
import { formatCurrency, formatDecimalString } from './format';

describe('formatDecimalString', () => {
  it.each([
    ['86666666666666.49', '86,666,666,666,666.49'],
    ['1234.5', '1,234.50'],
    ['200', '200.00'],
    ['999', '999.00'],
    ['1000', '1,000.00'],
    ['0.00', '0.00'],
    ['-1234567.5', '-1,234,567.50'],
  ])('formats %s from its digits as %s', (input, expected) => {
    expect(formatDecimalString(input)).toBe(expected);
  });

  it.each([
    ['01000.50', '1,000.50'],
    ['000.5', '0.50'],
    ['0', '0.00'],
    ['-01000.50', '-1,000.50'],
  ])('drops redundant leading zeros in %s, giving %s like formatCurrency', (input, expected) => {
    expect(formatDecimalString(input)).toBe(expected);
    expect(formatDecimalString(input)).toBe(formatCurrency(parseFloat(input)));
  });

  it.each(['abc', '', '1.234', '1e3', '1,234.50', '.5'])('returns null for the non-decimal string "%s"', (input) => {
    expect(formatDecimalString(input)).toBeNull();
  });
});

describe('formatCurrency', () => {
  // Happy path — typical positive amounts
  it('formats a whole number with two decimal places', () => {
    const result = formatCurrency(1000);
    expect(result).toBe('1,000.00');
  });

  it('formats a decimal amount with two decimal places', () => {
    const result = formatCurrency(1234.5);
    expect(result).toBe('1,234.50');
  });

  it('formats an amount that already has two decimal places', () => {
    const result = formatCurrency(1234.56);
    expect(result).toBe('1,234.56');
  });

  it('formats a small amount less than 1,000', () => {
    const result = formatCurrency(500);
    expect(result).toBe('500.00');
  });

  it('formats a large amount with comma separators', () => {
    const result = formatCurrency(1000000);
    expect(result).toBe('1,000,000.00');
  });

  // Rounding
  it('rounds down when the third decimal is less than 5', () => {
    const result = formatCurrency(1.234);
    expect(result).toBe('1.23');
  });

  it('rounds up when the third decimal is 5 or greater', () => {
    const result = formatCurrency(1.235);
    expect(result).toBe('1.24');
  });

  it('rounds up when the third decimal is greater than 5', () => {
    const result = formatCurrency(1.999);
    expect(result).toBe('2.00');
  });

  // Zero
  it('formats zero as 0.00', () => {
    const result = formatCurrency(0);
    expect(result).toBe('0.00');
  });

  // Negative values
  it('formats a negative amount', () => {
    const result = formatCurrency(-500);
    expect(result).toBe('-500.00');
  });

  it('formats a negative amount with comma separators', () => {
    const result = formatCurrency(-1234.56);
    expect(result).toBe('-1,234.56');
  });

  // Return type
  it('always returns a string', () => {
    expect(typeof formatCurrency(100)).toBe('string');
    expect(typeof formatCurrency(0)).toBe('string');
    expect(typeof formatCurrency(-100)).toBe('string');
  });

  // Precision edge cases
  it('formats a very small non-zero amount', () => {
    const result = formatCurrency(0.01);
    expect(result).toBe('0.01');
  });

  it('formats a value with more than two decimal digits by rounding', () => {
    const result = formatCurrency(9.999);
    expect(result).toBe('10.00');
  });
});
