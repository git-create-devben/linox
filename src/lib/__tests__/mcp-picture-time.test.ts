import { beforeEach, expect, it, vi } from 'vitest';

const loads = vi.hoisted(() => ({ count: 0 }));
vi.mock('@/lib/mcp/render-picture', () => {
  loads.count += 1;
  return { renderPicture: async () => null };
});
vi.mock('next/server', () => ({ after: () => undefined }));

import type { McpContext } from '@/lib/mcp/server';
import { guardTool } from '@/lib/mcp/views';

beforeEach(() => {
  loads.count = 0;
});

it('the drawing code is loaded only when there is time to draw', async () => {
  const answer = async (tookMs: number) => {
    const ctx = {
      grant: { scopes: ['admin:read'] }, origin: 'https://linox.test', ui: false, startedAt: Date.now() - tookMs,
    } as unknown as McpContext;
    const run = guardTool(ctx, { name: 'x', scope: 'admin:read', work: 'save' }, async () => ({
      view: { kind: 'orders', data: { orders: [], total: 0, partial: false } }, text: 'Done.',
    }));
    expect((await run({})).isError).toBeFalsy();
  };
  await answer(47_000);
  expect(loads.count).toBe(0);
  await answer(0);
  expect(loads.count).toBe(1);
});
