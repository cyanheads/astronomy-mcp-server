/**
 * @fileoverview JPL transport through the real Horizons request and retry boundary.
 * @module tests/services/jpl-client.test
 */
import { JsonRpcErrorCode } from '@cyanheads/mcp-ts-core/errors';
import { createMockContext, runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getEphemerisTool } from '@/mcp-server/tools/definitions/get-ephemeris.tool.js';
import { initEphemerisService } from '@/services/ephemeris/ephemeris-service.js';
import { HorizonsService, initHorizonsService } from '@/services/horizons/horizons-service.js';
import pkg from '../../package.json' with { type: 'json' };

const url = 'https://example.test/horizons';
const table = '$$SOE\n2027-Feb-20 00:00, , , 45, 12, 9, 5, 1.5, 0\n$$EOE';
const call = (designation: string, signal?: AbortSignal) =>
  new HorizonsService(url, 15000).ephemeris(
    designation,
    '2027-02-20',
    '2027-02-21',
    '1h',
    200,
    createMockContext(signal ? { signal } : {}),
  );

beforeEach(() => {
  vi.useFakeTimers();
  initEphemerisService();
  initHorizonsService(url, 15000);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('keeps a refused COMMAND nonretryable and strips the upstream response', async () => {
  const fetchSpy = vi.fn(
    async () => new Response("query parameter 'COMMAND' secret", { status: 400 }),
  );
  vi.stubGlobal('fetch', fetchSpy);
  await expect(call('433;')).rejects.toMatchObject({
    data: { reason: 'request_rejected' },
    message:
      'JPL Horizons refused the request for "433;": it rejected the value sent for designation.',
  });
  expect(fetchSpy).toHaveBeenCalledTimes(1);
});

it('queues across instances through body consumption, requeues retries and identifies every attempt', async () => {
  const order: string[] = [];
  const agents: (string | null)[] = [];
  const gate = Promise.withResolvers<void>();
  const fetchSpy = vi.fn(async (input: string, init: RequestInit) => {
    agents.push(new Headers(init.headers).get('user-agent'));
    order.push(new URL(input).searchParams.get('COMMAND') ?? '');
    if (order.length === 1) {
      return new Response(
        new ReadableStream({
          async start(controller) {
            await gate.promise;
            controller.enqueue(new TextEncoder().encode(table));
            controller.close();
          },
        }),
      );
    }
    if (order.length === 2) return new Response('busy', { status: 503 });
    return new Response(table);
  });
  vi.stubGlobal('fetch', fetchSpy);
  const calls = Promise.all(['21;', '22;', '23;', '24;', '25;', '26;'].map((d) => call(d)));
  await vi.advanceTimersByTimeAsync(0);
  const beforeRead = order.length;
  gate.resolve();
  await vi.advanceTimersByTimeAsync(3000);
  await calls;
  expect(beforeRead).toBe(1);
  expect(order).toEqual(["'21;'", "'22;'", "'23;'", "'24;'", "'25;'", "'26;'", "'22;'"]);
  expect(new Set(agents)).toEqual(
    new Set([
      `astronomy-mcp-server/${pkg.version} (+https://github.com/cyanheads/astronomy-mcp-server)`,
    ]),
  );
});

it('cancels queued and active calls without replacing cancellation with an outage', async () => {
  const fetchSpy = vi.fn(
    async (_input: string, init: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(init.signal?.reason));
      }),
  );
  vi.stubGlobal('fetch', fetchSpy);
  const active = new AbortController();
  const queued = new AbortController();
  const calls = Promise.allSettled([call('1;', active.signal), call('2;', queued.signal)]);
  await vi.advanceTimersByTimeAsync(0);
  queued.abort();
  active.abort();
  const results = await calls;
  expect(fetchSpy).toHaveBeenCalledTimes(1);
  expect(results[0]).toMatchObject({
    status: 'rejected',
    reason: { code: JsonRpcErrorCode.RequestCancelled },
  });
  // The pacer preserves the signal reason until a fetch has actually started.
  expect(results[1]).toEqual({ status: 'rejected', reason: queued.signal.reason });
});

it('sheds a waiter once with retry guidance on both surfaces', async () => {
  const gate = Promise.withResolvers<void>();
  const fetchSpy = vi.fn(async () => {
    await gate.promise;
    return new Response(table);
  });
  vi.stubGlobal('fetch', fetchSpy);
  const holding = new HorizonsService(url, 40000).ephemeris(
    '433;',
    '2027-02-20',
    '2027-02-21',
    '1h',
    200,
    createMockContext(),
  );
  const waiting = runToolContract(getEphemerisTool, { designation: '499' });
  await vi.advanceTimersByTimeAsync(30001);
  gate.resolve();
  await holding;
  const result = await waiting;
  expect(result.structuredContent).toMatchObject({
    error: { data: { reason: 'pacer_shed', retryAfter: expect.any(Number) } },
  });
  expect(JSON.stringify(result.content)).toContain('pacer_shed');
  expect(getEphemerisTool.errors?.find((e) => e.reason === 'pacer_shed')?.retryable).toBe(true);
  expect(fetchSpy).toHaveBeenCalledTimes(1);
});
