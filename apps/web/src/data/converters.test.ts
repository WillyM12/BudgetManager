import { householdFromDoc } from './converters';

describe('foyer', () => {
  it('lit les membres et leurs profils', () => {
    expect(
      householdFromDoc('f', {
        members: ['a', 'b', 3],
        profiles: { a: { firstName: 'Camille' } },
      }),
    ).toEqual({
      id: 'f',
      members: ['a', 'b'],
      profiles: { a: { firstName: 'Camille' }, b: { firstName: '' } },
    });
    expect(householdFromDoc('f', {})).toEqual({ id: 'f', members: [], profiles: {} });
  });
});
