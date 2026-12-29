import React from 'react';
import { resultWords } from '@/components/mcp/view-words';
import { Banner, Said } from '@/components/mcp/ViewParts';
import type { ResultView as Result } from '@/lib/mcp/proposals';

/** What happened to each product. One item alone is already covered by the summary. */
export function ResultItems({ items }: { items: Result['items'] }) {
  if (items.length < 2) return null;
  return (
    <section>
      <h2>Each product</h2>
      <ul className="mcpv-list">
        {items.map(({ name, ok, error }, i) => (
          <li key={i}>
            <strong>
              <Said>{name}</Said>
            </strong>
            <p>{ok ? 'Saved' : <Said>{error ?? 'Not saved'}</Said>}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function ResultView({ result }: { result: Result }) {
  return (
    <>
      <h1 tabIndex={-1}>Result of the change</h1>
      <Banner words={resultWords(result)} />
      <ResultItems items={result.items} />
    </>
  );
}
