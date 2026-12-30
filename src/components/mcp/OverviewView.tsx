import React from 'react';
import { ProductCard } from '@/components/mcp/ProductsView';
import { count } from '@/components/mcp/view-words';
import { AsOf } from '@/components/mcp/ViewParts';
import type { ShownOverview } from '@/lib/mcp/view-data';
import { formatMoney } from '@/lib/money';
import { ORDER_STAGES } from '@/types/orders';

export function OverviewView({ overview, asOf }: { overview: ShownOverview; asOf?: string }) {
  const { days, sales, paidOrders, late, soldOut, stuckJobs, byStage, partial } = overview;
  const { lowStock, lowStockTotal } = overview;
  const most = Math.max(1, ...ORDER_STAGES.map(({ key }) => byStage[key]));
  const tiles: [label: string, value: string, needsCare?: boolean][] = [
    ['Sales', formatMoney(sales)],
    ['Paid orders', String(paidOrders)],
    ['Late orders now', String(late), late > 0],
    ['Sold-out products now', String(soldOut)],
    ['Image jobs waiting over 30 minutes', String(stuckJobs), stuckJobs > 0],
  ];
  return (
    <>
      <h1 tabIndex={-1}>Store overview</h1>
      <AsOf time={asOf} />
      <p>Sales and paid orders cover {count(days, 'day')}, today included, in Lagos time.</p>
      {partial && (
        <p className="mcpv-banner mcpv-banner--warn">
          Only the most recent orders were read, so older orders are not counted.
        </p>
      )}
      <dl className="mcpv-tiles">
        {tiles.map(([label, value, needsCare]) => (
          <div key={label} className={needsCare ? 'mcpv-tile--warn' : undefined}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <section>
        <h2>Orders by stage</h2>
        <dl className="mcpv-bars">
          {ORDER_STAGES.map(({ key, label }) => (
            <div key={key}>
              <dt>{label}</dt>
              <dd>
                <span className="mcpv-bar" aria-hidden="true">
                  <span style={{ width: `${(byStage[key] / most) * 100}%` }} />
                </span>
                {byStage[key]}
              </dd>
            </div>
          ))}
        </dl>
      </section>
      <section>
        <h2>Low stock</h2>
        <p>
          {lowStock.length === 0 && 'No products are low in stock.'}
          {lowStock.length > 0 &&
            (lowStock.length < lowStockTotal
              ? `Showing the lowest ${lowStock.length} of ${count(lowStockTotal, 'product')}.`
              : count(lowStockTotal, 'product'))}
        </p>
        <ul className="mcpv-grid">
          {lowStock.map((product, i) => (
            <ProductCard key={i} product={product} />
          ))}
        </ul>
      </section>
    </>
  );
}
