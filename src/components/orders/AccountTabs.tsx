import Link from 'next/link';

interface AccountTabsProps {
  current: 'orders' | 'delivery';
}

/** Moves a signed-in customer between the two account pages, `/orders` and `/profile`. */
export function AccountTabs({ current }: AccountTabsProps) {
  return (
    <nav className="ord-tabs" aria-label="Your account">
      <Link
        href="/orders"
        className="ord-tab"
        aria-current={current === 'orders' ? 'page' : undefined}
      >
        Orders
      </Link>
      <Link
        href="/profile"
        className="ord-tab"
        aria-current={current === 'delivery' ? 'page' : undefined}
      >
        Delivery details
      </Link>
    </nav>
  );
}
