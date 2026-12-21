import { mealVoucherUsage } from './meal-vouchers.ts';

describe('mealVoucherUsage', () => {
  it('déduit les TR dépensés du solde de la carte', () => {
    // 35 de solde précédent + 180 reçus − 42 restants = 173 dépensés
    expect(mealVoucherUsage(35, 180, 42)).toEqual({
      used: 173,
      carriedOver: 42,
      inconsistent: false,
    });
  });

  it('signale un solde de fin supérieur au disponible', () => {
    expect(mealVoucherUsage(0, 100, 150).inconsistent).toBe(true);
  });

  it('signale un solde négatif', () => {
    expect(mealVoucherUsage(0, 0, -5).inconsistent).toBe(true);
  });
});
