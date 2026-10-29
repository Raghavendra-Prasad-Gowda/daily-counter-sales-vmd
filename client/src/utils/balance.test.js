import { describe, it, expect } from 'vitest';
import { balanceKind, balanceTextClass, balanceAvatarClass, formatBalance } from './balance';

describe('balance presentation', () => {
  it('tells owed, settled and advance apart', () => {
    expect(balanceKind(740.5)).toBe('owed');
    expect(balanceKind(0)).toBe('settled');
    expect(balanceKind(-5758.5)).toBe('advance');
  });

  it('colours owed red, settled green and an advance purple', () => {
    expect(balanceTextClass(1)).toBe('text-red-600');
    expect(balanceTextClass(0)).toBe('text-green-600');
    expect(balanceTextClass(-1)).toBe('text-purple-600');
    expect(balanceAvatarClass(1)).toMatch(/red/);
    expect(balanceAvatarClass(0)).toMatch(/green/);
    expect(balanceAvatarClass(-1)).toMatch(/purple/);
  });

  it('writes an advance as "Adv" plus the positive amount, never a minus sign', () => {
    expect(formatBalance(-5758.5)).toBe('Adv ₹5,758.50');
    expect(formatBalance(740.5)).toBe('₹740.50');
    expect(formatBalance(0)).toBe('₹0.00');
  });
});
