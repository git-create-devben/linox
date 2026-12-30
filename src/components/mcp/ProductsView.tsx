import React from 'react';
import { count, shopperPrice, stockWords } from '@/components/mcp/view-words';
import { AsOf, Photo, Said, Tag } from '@/components/mcp/ViewParts';
import type { ProductSummary } from '@/lib/admin-actions/products';
import { formatMoney } from '@/lib/money';

export function ProductCard({ product }: { product: ProductSummary }) {
  const { name, imageUrl, crop, price, discountPct, places, soldOut, hidden, processing } = product;
  const { sizes, offSizes = [] } = product;
  return (
    <li className="mcpv-row">
      <Photo imageUrl={imageUrl} crop={crop} name={name} />
      <div>
        <h3>
          <Said>{name}</Said>
        </h3>
        <p>
          <strong>{price > 0 ? shopperPrice(product) : 'No price set'}</strong>
          {price > 0 && discountPct > 0 && ` after ${discountPct}% off ${formatMoney(price)}`}
        </p>
        <p>Stock: {stockWords(product).toLowerCase()}</p>
        {sizes.length > 0 && (
          <p>
            Sizes: <Said>{sizes.join(', ')}</Said>
          </p>
        )}
        {offSizes.length > 0 && (
          <p>
            Turned off: <Said>{offSizes.join(', ')}</Said>
          </p>
        )}
        <p className="mcpv-mute">
          {places.length > 0 ? `Shown in ${places.join(', ')}` : 'Not placed in the store'}
        </p>
        {(soldOut || hidden || (processing && processing !== 'ready')) && (
          <p className="mcpv-tags">
            {soldOut && <Tag tone="bad">Sold out</Tag>}
            {hidden && <Tag>Hidden from shoppers</Tag>}
            {processing === 'failed' && <Tag tone="bad">Image failed</Tag>}
            {(processing === 'queued' || processing === 'processing') && (
              <Tag tone="warn">Image being made</Tag>
            )}
          </p>
        )}
      </div>
    </li>
  );
}

export function ProductsView({
  products,
  total,
  asOf,
}: {
  products: ProductSummary[];
  total: number;
  asOf?: string;
}) {
  return (
    <>
      <h1 tabIndex={-1}>Products</h1>
      <AsOf time={asOf} />
      <p>
        {products.length === 0
          ? 'No products to show.'
          : products.length < total
            ? `Showing ${products.length} of ${total} products.`
            : count(total, 'product')}
      </p>
      <ul className="mcpv-grid">
        {products.map((product, i) => (
          <ProductCard key={i} product={product} />
        ))}
      </ul>
    </>
  );
}
