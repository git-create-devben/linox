import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** React's state and effects for one component, since these tests have no browser to run it in. */
const run = vi.hoisted(() => ({
  isOn: false,
  isStale: false,
  at: 0,
  slots: [] as { value: unknown; stop?: void | (() => void) }[],
  effects: [] as (() => void)[],
}));
vi.mock('react', async (importOriginal) => {
  const real = await importOriginal<typeof import('react')>();
  const slot = (start: () => unknown) => (run.slots[run.at++] ??= { value: start() });
  const useState = (start: unknown) => {
    if (!run.isOn) return real.useState(start);
    const own = slot(() => (typeof start === 'function' ? (start as () => unknown)() : start));
    const set = (next: unknown) => {
      run.isStale ||= !Object.is(own.value, next);
      own.value = next;
    };
    return [own.value, set];
  };
  const useRef = (start: unknown) =>
    run.isOn ? slot(() => ({ current: start })).value : real.useRef(start);
  const useEffect = (effect: () => void | (() => void), deps: unknown[]) => {
    if (!run.isOn) return real.useEffect(effect, deps);
    const own = slot(() => null);
    const known = own.value as unknown[] | null;
    if (known?.every((dep, i) => Object.is(dep, deps[i]))) return;
    own.value = deps;
    run.effects.push(() => {
      own.stop?.();
      own.stop = effect();
    });
  };
  const faked = { ...real, useState, useRef, useEffect };
  return { ...faked, default: faked };
});

import { ProposalView } from '@/components/mcp/ProposalView';
import type { ProposalView as Proposal, ResultView } from '@/lib/mcp/proposals';

const NOW = new Date('2026-12-29T10:00:00.000Z');
const MINUTE = 60 * 1000;
const CONTACT = { email: 'chi@example.test', address: '2 Broad Street' };
const NOTE = 'The customer will be emailed when this is saved.';
const proposal = (over: Partial<Proposal> = {}): Proposal => ({
  id: 'p1',
  status: 'pending',
  sensitive: true,
  emailsCustomer: false,
  expiresAt: new Date(NOW.getTime() + 15 * MINUTE).toISOString(),
  actionLabel: 'Log paid order',
  notes: [NOTE],
  preview: { type: 'offline-order', customerName: 'Chi', total: 1, items: [] },
  ...over,
});

type Props = Parameters<typeof ProposalView>[0];
/** Draw until nothing changes, as React would. */
function draw(props: Props): string {
  let tree: ReactElement;
  run.isOn = true;
  do {
    run.isStale = false;
    run.at = 0;
    tree = ProposalView(props);
    run.effects.splice(0).forEach((effect) => effect());
  } while (run.isStale);
  run.isOn = false;
  return renderToStaticMarkup(tree);
}
const page = (over: Partial<Props> = {}): Props => ({
  proposal: proposal(),
  contact: CONTACT,
  onAction: async () => undefined,
  recheck: { run: vi.fn(), busy: false },
  ...over,
});

beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  vi.stubGlobal('document', new EventTarget());
  Object.assign(run, { slots: [], effects: [] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('when the time runs out on an open page', () => {
  it('asks the server once, and never advises asking again itself', () => {
    const props = page();
    expect(draw(props)).toContain('Log paid order</button>');
    vi.advanceTimersByTime(15 * MINUTE - 1);
    draw(props);
    expect(props.recheck?.run).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    const html = draw(props);
    expect(props.recheck?.run).toHaveBeenCalledTimes(1);
    // The same page drawn again while the answer is on its way, or after it failed.
    vi.advanceTimersByTime(MINUTE);
    draw({ ...props, recheck: { ...props.recheck!, busy: true } });
    document.dispatchEvent(new Event('visibilitychange'));
    draw({ ...props, recheck: { ...props.recheck!, busy: false } });
    expect(props.recheck?.run).toHaveBeenCalledTimes(1);

    expect(html).not.toContain('Log paid order</button>');
    expect(html).toMatch(/can no longer be saved here/);
    expect(html).toMatch(/history or the order before/);
    expect(html).not.toMatch(/Expired|ask for it again in the chat/);
  });

  it('says the same without a way to ask the server, or while offline', () => {
    for (const isOffline of [false, true]) {
      Object.assign(run, { slots: [] });
      vi.setSystemTime(NOW);
      if (isOffline) vi.stubGlobal('navigator', { onLine: false });
      const props = page(isOffline ? {} : { recheck: undefined });
      draw(props);
      vi.advanceTimersByTime(15 * MINUTE);
      expect(draw(props)).toMatch(/can no longer be saved here.*history or the order before/);
      if (props.recheck) expect(props.recheck.run).not.toHaveBeenCalled();
    }
  });

  it("shows the server's status once it answers", () => {
    const props = page();
    draw(props);
    vi.advanceTimersByTime(15 * MINUTE);
    draw(props);
    const saved: ResultView = { proposalId: 'p1', status: 'applied', summary: 'Order logged.', items: [] };
    const html = draw({ ...props, proposal: proposal({ status: 'applied' }), result: saved });
    expect(html).toContain('Order logged.');
    expect(html).not.toMatch(/can no longer be saved here/);
    expect(draw({ ...props, proposal: proposal({ status: 'expired' }) })).toContain('ask for it again');
  });

  it('hides the contact details and what would have happened', () => {
    const props = page();
    const before = draw(props);
    for (const text of ['chi@example.test', '2 Broad Street', NOTE]) expect(before).toContain(text);
    vi.advanceTimersByTime(15 * MINUTE);
    const after = draw(props);
    for (const text of ['chi@example.test', '2 Broad Street', NOTE]) expect(after).not.toContain(text);
  });

  it('keeps the buttons and asks nothing while an answer is unanswered', async () => {
    const props = page({ onAction: async () => Promise.reject(new Error('No reply came back.')) });
    draw(props);
    run.isOn = true;
    run.at = 0;
    const tree = ProposalView(props);
    run.isOn = false;
    const press = (node: unknown): (() => void) | undefined => {
      if (Array.isArray(node)) return node.map(press).find(Boolean);
      const props = (node as ReactElement<Record<string, unknown>> | null)?.props;
      if (!props) return undefined;
      return String(props.className).includes('mcpv-btn--primary')
        ? (props.onClick as () => void)
        : press(props.children);
    };
    press(tree)?.();
    await vi.advanceTimersByTimeAsync(0);
    vi.advanceTimersByTime(15 * MINUTE);
    const html = draw(props);
    expect(html).toContain('No reply came back.');
    expect(html).not.toContain('2 Broad Street');
    expect(html).toContain('Log paid order</button>');
    expect(props.recheck?.run).not.toHaveBeenCalled();
  });
});
