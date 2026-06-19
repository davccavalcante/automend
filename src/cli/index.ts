/**
 * The automend CLI binary.
 *
 * Wires the real process streams and node:fs into the environment-agnostic command logic in
 * commands.ts, then sets the exit code from the returned sysexits-style status. This is the only
 * Node-specific module in the package; everything else is node-free.
 *
 * @packageDocumentation
 */

import { readFileSync } from 'node:fs';
import process from 'node:process';
import { type CliIO, runCli } from './commands.js';

const io: CliIO = {
  write: (text) => {
    process.stdout.write(text);
  },
  error: (text) => {
    process.stderr.write(text);
  },
  readFile: (path) => readFileSync(path, 'utf8'),
};

runCli(process.argv.slice(2), io)
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error) => {
    process.stderr.write(`fatal: ${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 70;
  });
