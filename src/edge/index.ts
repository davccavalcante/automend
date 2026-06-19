/**
 * Edge entry point for @takk/automend.
 *
 * The entire AutoMend core is free of any Node built-in (the audit seal uses the Web Crypto API, not
 * node:crypto), so this entry is simply the full core, re-exported for runtimes that resolve the
 * `worker` or `edge` condition: Cloudflare Workers, Vercel Edge, Deno, Bun, and the browser. Only the
 * CLI is Node-specific and is never imported here.
 *
 * @packageDocumentation
 */

export * from '../index.js';
