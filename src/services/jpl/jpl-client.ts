/**
 * @fileoverview One process-wide queue for the JPL SSD APIs, including retries.
 * @module services/jpl/jpl-client
 */
import type { Context } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode, McpError } from '@cyanheads/mcp-ts-core/errors';
import { createPacer, fetchWithTimeout, withRetry } from '@cyanheads/mcp-ts-core/utils';
import pkg from '../../../package.json' with { type: 'json' };

const pacer = createPacer({ name: 'JPL', maxConcurrent: 1 });
const userAgent = `astronomy-mcp-server/${pkg.version} (+https://github.com/cyanheads/astronomy-mcp-server)`;

/** Local queue pressure is distinct from an upstream outage. */
export const PACER_SHED_ERROR = {
  reason: 'pacer_shed',
  code: JsonRpcErrorCode.RateLimited,
  when: 'The JPL request could not start within the queue wait budget.',
  recovery: 'Wait retryAfter seconds before trying again.',
  retryable: true,
  thrownBy: 'service',
} as const;

/** Preserve cancellation and local backpressure at the service error boundary. */
export function isJplInterruption(err: unknown, ctx: Context): boolean {
  return (
    ctx.signal.aborted ||
    (err instanceof McpError &&
      (err.code === JsonRpcErrorCode.RequestCancelled ||
        err.data?.reason === PACER_SHED_ERROR.reason))
  );
}

/** Hold the slot until the body finishes. Each attempt gets a new place in line. */
export function fetchJplText(url: string, timeoutMs: number, ctx: Context): Promise<string> {
  return withRetry(
    ({ signal }) =>
      pacer.run(
        async () => {
          const response = await fetchWithTimeout(url, timeoutMs, ctx, {
            signal,
            headers: { 'User-Agent': userAgent },
          });
          return response.text();
        },
        { signal, maxWaitMs: 30_000 },
      ),
    { operation: 'JPL', context: ctx, signal: ctx.signal, baseDelayMs: 2000, deadlineMs: 60_000 },
  );
}

/** Reject queued calls when the server stops. */
export function disposeJplClient(): void {
  pacer.dispose();
}
