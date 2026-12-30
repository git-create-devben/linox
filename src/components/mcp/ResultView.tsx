import React from 'react';
import { resultWords } from '@/components/mcp/view-words';
import { Banner, Said } from '@/components/mcp/ViewParts';
import type { Recheck } from '@/components/mcp/ProposalView';
import type { ResultView as Result } from '@/lib/mcp/proposals';

/** What happened to each product. One item alone is already covered by the summary. */
export function ResultItems({ items }: { items: Result['items'] }) {
  if (items.length < 2) return null;
  return (
    <section>
      <h2>Each product</h2>
      <ul className="mcpv-list">
        {items.map(({ name, ok, unsure, error }, i) => (
          <li key={i}>
            <strong>
              <Said>{name}</Said>
            </strong>
            <p>{ok ? 'Saved' : <Said>{error ?? (unsure ? 'Not confirmed as saved' : 'Not saved')}</Said>}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Why the last check failed, and the button to ask again. */
export function CheckAgain({ recheck, isOffered }: { recheck?: Recheck; isOffered: boolean }) {
  if (!recheck) return null;
  return (
    <>
      <p role="alert">{recheck.problem}</p>
      {isOffered && (
        <button
          type="button"
          className="mcpv-btn"
          aria-disabled={recheck.busy}
          onClick={() => !recheck.busy && recheck.run()}
        >
          {recheck.busy ? 'Checking…' : 'Check again'}
        </button>
      )}
    </>
  );
}

export function ResultView({ result, recheck }: { result: Result; recheck?: Recheck }) {
  return (
    <>
      <h1 tabIndex={-1}>Result of the change</h1>
      <Banner words={resultWords(result)}>
        <CheckAgain recheck={recheck} isOffered={Boolean(result.saving)} />
      </Banner>
      <ResultItems items={result.items} />
    </>
  );
}
