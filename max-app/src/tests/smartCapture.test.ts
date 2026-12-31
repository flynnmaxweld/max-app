import { describe, expect, it } from 'vitest';
import { parseSmartCapture } from '../services/smartCapture';

describe('smart capture', () => {
  it('does not match category words inside other words', () => {
    expect(parseSmartCapture('team sync 3', 'today')?.kind).toBe('task');
    expect(parseSmartCapture('250 coffee', 'today')?.kind).toBe('transaction');
  });
  it('lets a picked type override the guess', () => {
    expect(parseSmartCapture('250 coffee', 'today', 'INR', 'task')?.kind).toBe('task');
    expect(parseSmartCapture('note: prep slides', 'today', 'INR', 'task')?.kind).toBe('task');
    expect(parseSmartCapture('book 1,200', 'today', 'INR', 'expense')).toMatchObject({ amountMinor: 120000 });
    expect(parseSmartCapture('book', 'today', 'INR', 'expense')).toBeNull();
  });
});
