import { householdFromDoc, pickHousehold } from './converters';

describe('foyer', () => {
  it('lit les membres et leurs profils', () => {
    expect(
      householdFromDoc('f', {
        members: ['a', 'b', 3],
        profiles: { a: { firstName: 'Camille', transferPattern: 'CAMILLE BUDGET' } },
        dismissedAlerts: ['starts:x:2026-12', 4],
        loanPatterns: ['ECH PRET 03', ' ', 7],
      }),
    ).toEqual({
      id: 'f',
      members: ['a', 'b'],
      profiles: {
        a: { firstName: 'Camille', transferPattern: 'CAMILLE BUDGET' },
        b: { firstName: '' },
      },
      dismissedAlerts: ['starts:x:2026-12'],
      loanPatterns: ['ECH PRET 03'],
    });
    expect(householdFromDoc('f', {})).toEqual({
      id: 'f',
      members: [],
      profiles: {},
      dismissedAlerts: [],
      loanPatterns: [],
    });
  });
});

describe('pickHousehold', () => {
  const at = (ms: number) => ({ toMillis: () => ms });
  const seul = { id: 'seul', data: { members: ['b'], createdAt: at(1) } };
  const deux = { id: 'deux', data: { members: ['a', 'b'], createdAt: at(2) } };
  const ancien = { id: 'ancien', data: { members: ['a', 'b'], createdAt: at(0) } };

  it('préfère le foyer à deux, puis le plus ancien', () => {
    expect(pickHousehold([seul, deux])?.id).toBe('deux');
    expect(pickHousehold([deux, ancien, seul])?.id).toBe('ancien');
  });

  it('accepte un foyer sans date (en cours de création) ou sans membres', () => {
    expect(pickHousehold([{ id: 'neuf', data: { members: ['a'], createdAt: null } }])?.id).toBe(
      'neuf',
    );
    expect(pickHousehold([{ id: 'x', data: {} }, seul])?.id).toBe('seul');
    expect(pickHousehold([])).toBeUndefined();
  });
});
