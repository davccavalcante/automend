/**
 * Minimal argument parser for the automend CLI.
 *
 * Splits an argv tail into a command, positional arguments, and `--flag` or `--flag value` options.
 * No dependency, no surprises.
 *
 * @packageDocumentation
 */

/** A parsed command line. */
export interface ParsedArgs {
  readonly command: string | undefined;
  readonly positionals: ReadonlyArray<string>;
  readonly flags: Readonly<Record<string, string | boolean>>;
}

/** Parse an argv tail (without `node` and the script path). */
export function parseArgs(argv: ReadonlyArray<string>): ParsedArgs {
  const positionals: string[] = [];
  const flags: Record<string, string | boolean> = {};
  let command: string | undefined;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === undefined) {
      continue;
    }
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith('--')) {
        flags[key] = next;
        i += 1;
      } else {
        flags[key] = true;
      }
    } else if (command === undefined) {
      command = arg;
    } else {
      positionals.push(arg);
    }
  }

  return { command, positionals, flags };
}
