import { describe, expect, it } from 'vitest';
import {
  ADMIN_PIECE_TYPE,
  NEW_ARRIVALS,
  NEW_ARRIVAL_PRODUCTS,
  arrivalOptionImage,
  arrivalOptionProductId,
  arrivalProductId,
  resolveArrivals,
} from '../new-arrivals';

const seed = NEW_ARRIVAL_PRODUCTS[arrivalProductId('black-crimson')];
const added = {
  ...seed,
  id: 'new-piece',
  name: 'New piece',
  type: ADMIN_PIECE_TYPE,
  image: '/api/studio/assets/home/products/new.webp',
};

describe('resolveArrivals', () => {
  it('puts admin-added pieces first with their own photo and product id', () => {
    const list = resolveArrivals({ ...NEW_ARRIVAL_PRODUCTS, [added.id]: added });
    expect(list).toHaveLength(NEW_ARRIVALS.length + 1);
    expect(arrivalOptionProductId(list[0])).toBe('new-piece');
    expect(arrivalOptionImage(list[0])).toBe(added.image);
    expect(arrivalOptionProductId(list[1])).toBe(arrivalProductId(NEW_ARRIVALS[0].key));
  });

  it('leaves out archived and deleted pieces, and other catalogue products', () => {
    const list = resolveArrivals(
      {
        ...NEW_ARRIVAL_PRODUCTS,
        [seed.id]: { ...seed, archived: true },
        [added.id]: { ...added, archived: true },
        campaign: { ...added, id: 'campaign', type: 'LINØX Collection' },
      },
      [arrivalProductId('black-white')]
    );
    expect(list.map((option) => option.key)).toEqual(NEW_ARRIVALS.slice(2).map((o) => o.key));
  });
});
