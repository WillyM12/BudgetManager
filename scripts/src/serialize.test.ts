import { countDocuments, decode, encode, type DumpedDocument } from './serialize';

const ts = (seconds: number, nanoseconds: number) => ({
  seconds,
  nanoseconds,
  toDate: () => new Date(seconds * 1000),
});

describe('encode / decode', () => {
  it('conserve les horodatages imbriqués', () => {
    const original = {
      label: 'Électricité',
      amount: 120.5,
      versions: [{ from: ts(1_700_000_000, 5), amount: 110 }],
      meta: { createdAt: ts(1_600_000_000, 0), tags: null },
    };
    const json = JSON.parse(JSON.stringify(encode(original))) as unknown;
    const restored = decode(json, (s, n) => ({ s, n }));
    expect(restored).toEqual({
      label: 'Électricité',
      amount: 120.5,
      versions: [{ from: { s: 1_700_000_000, n: 5 }, amount: 110 }],
      meta: { createdAt: { s: 1_600_000_000, n: 0 }, tags: null },
    });
  });

  it('ne confond pas un objet ordinaire avec un horodatage', () => {
    const value = { __timestamp: 'texte', other: 1 };
    expect(decode(encode(value), () => 'ts')).toEqual(value);
  });
});

describe('countDocuments', () => {
  it('compte aussi les sous-collections', () => {
    const doc = (id: string, collections: Record<string, DumpedDocument[]> = {}) => ({
      id,
      data: {},
      collections,
    });
    expect(
      countDocuments({ households: [doc('h', { charges: [doc('a'), doc('b')] })], other: [] }),
    ).toBe(3);
  });
});
