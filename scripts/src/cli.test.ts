import { parseArgs } from 'node:util';
import { cliArgs } from './cli.ts';

describe('cliArgs', () => {
  const options = { out: { type: 'string' } } as const;

  it('écarte le séparateur que pnpm transmet', () => {
    expect(cliArgs(['--', '--out', 'x'])).toEqual(['--out', 'x']);
    expect(parseArgs({ args: cliArgs(['--', '--out', 'x']), options }).values.out).toBe('x');
  });

  it('laisse les arguments tels quels sans séparateur', () => {
    expect(cliArgs(['--out', 'x'])).toEqual(['--out', 'x']);
    expect(cliArgs([])).toEqual([]);
  });
});
