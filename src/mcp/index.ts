/**
 * MCP bridge.
 *
 * Wraps a duck-typed MCP client so a failed tool call (a thrown error or a result flagged
 * `isError`) becomes a recovery trigger. MCP tool errors are a primary cause of agent derailment, so
 * AutoMend routes them through the same detect, decide, act loop as any other issue. No MCP SDK is
 * imported; the client only needs a `callTool` method.
 *
 * @packageDocumentation
 */

import { toToolErrorIssue } from '../interceptors/index.js';
import { decideRecovery, runRecovery } from '../recovery/index.js';
import type {
  Issue,
  RecoveryExecutors,
  RecoveryPolicy,
  RecoveryState,
  Severity,
} from '../types.js';

export type { Issue, RecoveryExecutors, Severity } from '../types.js';

/** A single MCP tool call. */
export interface McpToolCall {
  readonly name: string;
  readonly arguments?: unknown;
}

/** The minimal MCP client surface AutoMend needs. */
export interface McpClientLike {
  callTool(call: McpToolCall): Promise<unknown>;
}

/** Configuration for {@link interceptMcpClient}. */
export interface McpGuardOptions {
  readonly policy?: RecoveryPolicy;
  readonly executors?: RecoveryExecutors<unknown>;
  readonly state?: RecoveryState;
  /** Severity assigned to tool errors. Defaults to `high`. */
  readonly severity?: Severity;
  /** Inspect a non-error tool result and return an {@link Issue} to recover from, or null. */
  readonly inspect?: (result: unknown, call: McpToolCall) => Issue | null;
  /** Map a thrown error to an {@link Issue}. Defaults to a tool error at the configured severity. */
  readonly onError?: (error: unknown, call: McpToolCall) => Issue;
}

/** Duck-type the standard MCP error result shape, `{ isError: true }`. */
export function isMcpError(result: unknown): boolean {
  return (
    typeof result === 'object' &&
    result !== null &&
    (result as { isError?: unknown }).isError === true
  );
}

/**
 * Wrap an MCP client so failed tool calls route through recovery. The returned client is drop-in:
 * `callTool` resolves to the original result when there is no issue, to a recovery executor's result
 * when one ran, and rethrows the original error when nothing recovered it.
 */
export function interceptMcpClient(
  client: McpClientLike,
  guard: McpGuardOptions = {},
): McpClientLike {
  const severity = guard.severity ?? 'high';

  async function route(issue: Issue): Promise<{ executed: boolean; result?: unknown }> {
    const decision = decideRecovery(issue, guard.policy, guard.state);
    return runRecovery(decision, guard.executors ?? {});
  }

  return {
    async callTool(call: McpToolCall): Promise<unknown> {
      let result: unknown;
      try {
        result = await client.callTool(call);
      } catch (error) {
        const issue = guard.onError
          ? guard.onError(error, call)
          : toToolErrorIssue(error, severity);
        const outcome = await route(issue);
        if (outcome.executed) {
          return outcome.result;
        }
        throw error;
      }

      const issue = classify(result, call, guard, severity);
      if (issue === null) {
        return result;
      }
      const outcome = await route(issue);
      return outcome.executed ? outcome.result : result;
    },
  };
}

function classify(
  result: unknown,
  call: McpToolCall,
  guard: McpGuardOptions,
  severity: Severity,
): Issue | null {
  if (isMcpError(result)) {
    return {
      kind: 'tool-error',
      severity,
      detail: `MCP tool "${call.name}" returned an error result`,
      data: result,
    };
  }
  return guard.inspect ? guard.inspect(result, call) : null;
}
