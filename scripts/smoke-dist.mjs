/**
 * Distribution smoke test for @takk/automend.
 *
 * Exercises the BUILT artifacts in dist/ exactly as a consumer would: the ESM and CJS core, every
 * secondary entry, and the compiled CLI run as a single Node process (never through a tsx wrapper,
 * so the exit codes are the CLI's own). Any failure throws and exits non-zero, so it gates
 * publishing. Run after `pnpm build`.
 */

import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);

function assert(condition, label) {
  if (!condition) {
    throw new Error(`smoke assertion failed: ${label}`);
  }
}

const checks = [];
function check(label, fn) {
  checks.push({ label, fn });
}

check('ESM core guards a clean run as healthy', async () => {
  const { createAutoMend } = await import('../dist/index.js');
  const am = createAutoMend({ audit: false });
  const report = await am.guard({
    confidence: [{ name: 'self', value: 0.95 }],
    claims: [{ id: '1', type: 'grounded', evidenceType: 'observed' }],
  });
  assert(report.healthy === true, 'clean run is healthy');
  assert(report.issues.length === 0, 'no issues');
});

check('detects low confidence and runs a recovery executor', async () => {
  const { createAutoMend } = await import('../dist/index.js');
  const am = createAutoMend({ audit: false });
  const report = await am.guard({
    confidence: [{ name: 'self', value: 0.05 }],
    executors: { retry: () => 'retried', escalate: () => 'escalated' },
  });
  assert(report.healthy === false, 'unhealthy on low confidence');
  assert(report.issues[0].kind === 'low-confidence', 'low-confidence issue');
  assert(report.recovery && report.recovery.executed === true, 'recovery executed');
});

check('grounding flags a contradicted output as replan', async () => {
  const { assessGrounding } = await import('../dist/grounding/index.js');
  const result = assessGrounding([
    { id: '1', type: 'grounded', evidenceType: 'observed' },
    { id: '2', type: 'contradicted', evidenceType: 'observed' },
  ]);
  assert(result.tier === 'replan', 'contradiction drives replan');
  assert(result.score === 0, 'clamped to zero');
});

check('drift detects an out-of-baseline value', async () => {
  const { createAutoMend } = await import('../dist/index.js');
  const am = createAutoMend({ audit: false });
  for (let i = 0; i < 6; i += 1) {
    am.observe({ latency: 100 + (i % 2) });
  }
  const report = await am.guard({ sample: { latency: 9000 } });
  assert(report.drift && report.drift.drifted === true, 'drift detected');
  assert(report.issues[0].kind === 'drift', 'drift issue raised');
});

check('CJS core loads', () => {
  const cjs = require('../dist/index.cjs');
  assert(typeof cjs.createAutoMend === 'function', 'cjs createAutoMend');
  assert(typeof cjs.scoreConfidence === 'function', 'cjs scoreConfidence');
  assert(typeof cjs.decideRecovery === 'function', 'cjs decideRecovery');
  assert(typeof cjs.sealAuditLog === 'function', 'cjs sealAuditLog');
});

check('audit seal is tamper-evident', async () => {
  const { createAuditLog, verifyAuditLog } = await import('../dist/audit/index.js');
  const logger = createAuditLog({ id: 'smoke', clock: () => 0 });
  logger.append('detection', 'low confidence', { score: 0.1 });
  const seal = await logger.seal();
  assert(/^[0-9a-f]{64}$/.test(seal.root), 'sha-256 hex root');
  assert((await logger.verify(seal)).valid === true, 'unmodified verifies');
  const tampered = { id: 'smoke', entries: [{ seq: 0, at: 0, type: 'detection', summary: 'X' }] };
  assert((await verifyAuditLog(tampered, seal)).valid === false, 'tamper detected');
});

check('mcp bridge routes a tool error through recovery', async () => {
  const { interceptMcpClient } = await import('../dist/mcp/index.js');
  const client = { callTool: () => Promise.resolve({ isError: true }) };
  const guarded = interceptMcpClient(client, { executors: { escalate: () => ({ ok: true }) } });
  const out = await guarded.callTool({ name: 'search', arguments: {} });
  assert(out && out.ok === true, 'recovery result returned for tool error');
});

check('detectors classify claims and flag a loop', async () => {
  const { classifyClaims, detectLoop, loopIssue } = await import('../dist/detectors/index.js');
  const claims = classifyClaims(
    [{ id: '1', text: 'the sky is blue today' }],
    ['observation: the sky is blue today'],
  );
  assert(claims[0].type === 'grounded', 'lexical matcher grounds an overlapping claim');
  const loop = detectLoop(['a', 'a', 'a']);
  assert(loop.looping === true, 'loop detected');
  const issue = loopIssue(loop);
  assert(issue && issue.kind === 'loop', 'loop issue built');
});

check('guard accepts an external loop issue and escalates', async () => {
  const { createAutoMend } = await import('../dist/index.js');
  const am = createAutoMend({ audit: false });
  const report = await am.guard({
    issues: [{ kind: 'loop', severity: 'high' }],
    executors: { escalate: () => 'stopped' },
  });
  assert(report.healthy === false, 'external issue makes it unhealthy');
  assert(report.recovery && report.recovery.result === 'stopped', 'recovery ran');
});

check('every secondary entry loads', async () => {
  const entries = [
    'confidence',
    'detectors',
    'grounding',
    'drift',
    'recovery',
    'escalation',
    'audit',
    'interceptors',
    'mcp',
    'edge',
  ];
  for (const entry of entries) {
    const module = await import(`../dist/${entry}/index.js`);
    assert(Object.keys(module).length > 0, `${entry} has exports`);
  }
});

check('compiled CLI runs as a single node process with correct exit codes', () => {
  const cliPath = fileURLToPath(new URL('../dist/cli/index.js', import.meta.url));
  const version = spawnSync('node', [cliPath, 'version'], { encoding: 'utf8' });
  assert(version.status === 0, 'cli version exit 0');
  assert(version.stdout.trim() === '1.0.0', 'cli version prints 1.0.0');

  const help = spawnSync('node', [cliPath, 'help'], { encoding: 'utf8' });
  assert(help.status === 0, 'cli help exit 0');
  assert(help.stdout.includes('automend'), 'cli help mentions automend');

  const unknown = spawnSync('node', [cliPath, 'frobnicate'], { encoding: 'utf8' });
  assert(unknown.status === 64, 'cli unknown command exit 64');

  const signalsPath = join(tmpdir(), `automend-smoke-${process.pid}.json`);
  writeFileSync(signalsPath, JSON.stringify({ signals: [{ name: 'self', value: 0.9 }] }), 'utf8');
  const score = spawnSync('node', [cliPath, 'score', signalsPath], { encoding: 'utf8' });
  assert(score.status === 0, 'cli score exit 0');
  assert(score.stdout.includes('verdict=high'), 'cli score prints the verdict');
});

let failures = 0;
for (const { label, fn } of checks) {
  try {
    await fn();
    process.stdout.write(`ok   ${label}\n`);
  } catch (error) {
    failures += 1;
    process.stdout.write(
      `FAIL ${label}: ${error instanceof Error ? error.message : String(error)}\n`,
    );
  }
}

if (failures > 0) {
  process.stdout.write(`\n${failures} smoke check(s) failed.\n`);
  process.exit(1);
}
process.stdout.write(`\nall ${checks.length} smoke checks passed.\n`);
