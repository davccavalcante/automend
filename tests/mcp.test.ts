import { describe, expect, it } from 'vitest';
import type { McpClientLike } from '../src/mcp/index.js';
import { interceptMcpClient, isMcpError } from '../src/mcp/index.js';

describe('isMcpError', () => {
  it('detects the standard MCP error result shape', () => {
    expect(isMcpError({ isError: true })).toBe(true);
    expect(isMcpError({ isError: false })).toBe(false);
    expect(isMcpError({})).toBe(false);
    expect(isMcpError(null)).toBe(false);
    expect(isMcpError('error')).toBe(false);
  });
});

describe('interceptMcpClient', () => {
  it('passes a clean result through unchanged', async () => {
    const client: McpClientLike = { callTool: () => Promise.resolve({ ok: true }) };
    const guarded = interceptMcpClient(client);
    expect(await guarded.callTool({ name: 'search' })).toEqual({ ok: true });
  });

  it('routes an isError result through recovery and returns the recovery result', async () => {
    const client: McpClientLike = { callTool: () => Promise.resolve({ isError: true }) };
    const guarded = interceptMcpClient(client, {
      executors: { escalate: () => ({ recovered: true }) },
    });
    expect(await guarded.callTool({ name: 'search' })).toEqual({ recovered: true });
  });

  it('returns the original error result when nothing recovers it', async () => {
    const client: McpClientLike = { callTool: () => Promise.resolve({ isError: true }) };
    const guarded = interceptMcpClient(client);
    expect(await guarded.callTool({ name: 'search' })).toEqual({ isError: true });
  });

  it('routes a thrown error through recovery', async () => {
    const client: McpClientLike = {
      callTool: () => Promise.reject(new Error('network down')),
    };
    const guarded = interceptMcpClient(client, {
      executors: { escalate: () => 'handled' },
    });
    expect(await guarded.callTool({ name: 'fetch' })).toBe('handled');
  });

  it('rethrows a thrown error when nothing recovers it', async () => {
    const client: McpClientLike = {
      callTool: () => Promise.reject(new Error('network down')),
    };
    const guarded = interceptMcpClient(client);
    await expect(guarded.callTool({ name: 'fetch' })).rejects.toThrowError('network down');
  });

  it('honors a custom inspect for non-error results', async () => {
    const client: McpClientLike = { callTool: () => Promise.resolve({ rows: [] }) };
    const guarded = interceptMcpClient(client, {
      inspect: (result) =>
        Array.isArray((result as { rows: unknown[] }).rows) &&
        (result as { rows: unknown[] }).rows.length === 0
          ? { kind: 'ungrounded', severity: 'low' }
          : null,
      executors: { retry: () => ({ rows: [1] }) },
    });
    expect(await guarded.callTool({ name: 'query' })).toEqual({ rows: [1] });
  });
});
