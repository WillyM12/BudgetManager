import { mapPair } from './pair.ts';

describe('mapPair', () => {
  it('transforme chaque élément avec son index', () => {
    expect(mapPair(['a', 'b'], (value, index) => `${value}${String(index)}`)).toEqual(['a0', 'b1']);
  });
});
