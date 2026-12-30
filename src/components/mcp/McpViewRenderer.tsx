'use client';

import React from 'react';
import { OrdersView } from '@/components/mcp/OrdersView';
import { OrderView } from '@/components/mcp/OrderView';
import { OverviewView } from '@/components/mcp/OverviewView';
import { ProductsView } from '@/components/mcp/ProductsView';
import { ProposalView } from '@/components/mcp/ProposalView';
import type { OnAction, Recheck, Review } from '@/components/mcp/ProposalView';
import { ResultView } from '@/components/mcp/ResultView';
import { PhotoAddressContext } from '@/components/mcp/ViewParts';
import type { PhotoAddress } from '@/components/mcp/ViewParts';
import type { Contact } from '@/lib/mcp/contact-details';
import type { McpView } from '@/lib/mcp/view-data';
import '@/styles/mcp-views.css';

export interface McpViewProps {
  view: McpView;
  /** Where an offline order goes. Shown only when given. */
  contact?: Contact | null;
  /** The app that prepared a change, by the name it chose for itself. */
  clientName?: string;
  /** Saves or cancels a change. Without it there are no buttons. */
  onAction?: OnAction;
  /** Asks the server for the change as it is now. */
  recheck?: Recheck;
  /** The way to the page where a person approves. With it there is no save button here. */
  review?: Review;
  /** The device's own setting when left out. */
  theme?: 'light' | 'dark';
  /** Changes or refuses the address of each photo. */
  photoAddress?: PhotoAddress;
}

function Shown({ view, contact, clientName, onAction, recheck, review }: McpViewProps) {
  switch (view.kind) {
    case 'overview':
      return <OverviewView overview={view.data} asOf={view.asOf} />;
    case 'products':
      return <ProductsView {...view.data} asOf={view.asOf} />;
    case 'orders':
      return <OrdersView {...view.data} asOf={view.asOf} />;
    case 'order':
      return <OrderView order={view.data} asOf={view.asOf} />;
    case 'proposal':
      return (
        <ProposalView
          // Never carry an error or a lock over to another change.
          key={view.data.id}
          proposal={view.data}
          result={view.result}
          contact={contact}
          clientName={clientName}
          onAction={onAction}
          recheck={recheck}
          review={review}
        />
      );
    case 'result':
      return <ResultView result={view.data} recheck={recheck} />;
  }
}

/**
 * Draws any view, on LINØX pages and inside AI apps' cards. Everything it uses is plain React and
 * `mcp-views.css`: no Next.js, app state or server code.
 */
export function McpViewRenderer({ theme, photoAddress, ...props }: McpViewProps) {
  const view = (
    <div className="mcpv" data-theme={theme}>
      <Shown {...props} />
    </div>
  );
  return photoAddress ? (
    <PhotoAddressContext.Provider value={photoAddress}>{view}</PhotoAddressContext.Provider>
  ) : (
    view
  );
}
