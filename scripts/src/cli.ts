/**
 * Arguments de la ligne de commande d'un script. pnpm transmet tel quel le
 * séparateur de `pnpm … backup -- --out x` : on l'écarte, sans quoi
 * `parseArgs` lirait la suite comme des arguments positionnels.
 */
export function cliArgs(argv: readonly string[] = process.argv.slice(2)): string[] {
  return argv[0] === '--' ? argv.slice(1) : [...argv];
}
