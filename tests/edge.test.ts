import { describe, expect, it } from 'vitest';
import * as edge from '../src/edge/index.js';

describe('edge entry', () => {
  it('re-exports the full node-free core surface', () => {
    expect(typeof edge.createAutoMend).toBe('function');
    expect(typeof edge.scoreConfidence).toBe('function');
    expect(typeof edge.assessGrounding).toBe('function');
    expect(typeof edge.checkDrift).toBe('function');
    expect(typeof edge.decideRecovery).toBe('function');
    expect(typeof edge.buildEscalation).toBe('function');
    expect(typeof edge.createAuditLog).toBe('function');
    expect(typeof edge.interceptMcpClient).toBe('function');
    expect(typeof edge.classifyClaims).toBe('function');
    expect(typeof edge.detectLoop).toBe('function');
    expect(typeof edge.AutoMendError).toBe('function');
  });

  it('runs a full guard pass on the edge surface', async () => {
    const am = edge.createAutoMend({ audit: false });
    const report = await am.guard({ confidence: [{ name: 'self', value: 0.95 }] });
    expect(report.healthy).toBe(true);
  });
});
