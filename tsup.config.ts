import { defineConfig } from 'tsup';

/**
 * Build configuration for @takk/automend.
 *
 * Ten library entry points (dual ESM + CJS, each with its own .d.ts) plus the Node-only CLI
 * (ESM with shebang). Every library bundle is platform-neutral and pulls no Node built-in (the
 * audit log seal uses the Web Crypto API, not node:crypto), so the whole self-healing surface
 * (confidence, grounding, drift, recovery, escalation, audit, interceptors, the MCP bridge, and
 * edge) is importable in browsers, edge runtimes, and embedded targets. The CLI is the only
 * Node-targeted artifact; it reads and writes audit and claim files through node:fs and node:process.
 */
export default defineConfig([
  {
    entry: {
      index: 'src/index.ts',
      'confidence/index': 'src/confidence/index.ts',
      'detectors/index': 'src/detectors/index.ts',
      'grounding/index': 'src/grounding/index.ts',
      'drift/index': 'src/drift/index.ts',
      'recovery/index': 'src/recovery/index.ts',
      'escalation/index': 'src/escalation/index.ts',
      'audit/index': 'src/audit/index.ts',
      'interceptors/index': 'src/interceptors/index.ts',
      'mcp/index': 'src/mcp/index.ts',
      'edge/index': 'src/edge/index.ts',
    },
    format: ['esm', 'cjs'],
    dts: true,
    sourcemap: true,
    clean: true,
    treeshake: true,
    splitting: false,
    minify: false,
    target: 'es2022',
    platform: 'neutral',
    removeNodeProtocol: false,
    external: [/^node:/],
  },
  {
    entry: {
      'cli/index': 'src/cli/index.ts',
    },
    format: ['esm'],
    dts: false,
    sourcemap: true,
    clean: false,
    treeshake: true,
    splitting: false,
    minify: false,
    target: 'es2022',
    platform: 'node',
    banner: {
      js: '#!/usr/bin/env node',
    },
  },
]);
