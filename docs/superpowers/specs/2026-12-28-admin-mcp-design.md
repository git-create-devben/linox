# LINØX admin MCP: design

Status: approved 2026-12-28. Nothing is built yet.

## What it is

An MCP server inside the LINØX app. An admin connects it to an AI app, then runs the store by chatting: "drop the black hoodie to ₦25,000", "what needs shipping today?". Answers come back as visual cards, not only text.

**Why:** the admin manager should not need to open the admin panel for everyday work.

### Decided by the owner

- It must work with any AI app that supports MCP, not one vendor.
- The admin sees things drawn out: photos, tracking lines, charts, before and after.
- Clickable cards where the AI app supports them. Pictures, or text and a link, elsewhere.

### Goals

- Everyday product and order work needs no visit to the admin panel.
- The admin sees every change before it is saved.
- No customer email, deletion or reset happens without a person approving it.

### Non-goals

- Replacing or redesigning the admin panel. It stays as the backup.
- Customer-facing AI shopping.
- Refunds or moving money. The app has no refund code today, and this adds none.
- Changing who is an admin.

### It has failed if

- The AI reports something as done when it was not.
- An AI edit silently overwrites another person's edit or a stock count.
- Text typed by a customer can make the AI change the store.

## Approaches considered

| Approach | Trade-off |
|---|---|
| **Cards with fallbacks (chosen)** | Most work. Visual, and still usable in apps without cards. |
| Pictures only | Simpler, but no buttons, so every approval is typed or done by link. |
| Linked pages | Most compatible, but sends the admin back to a website. |

## What the code check found

1. **Products live in two places.** Studio products are separate Firestore documents. Storefront products (runway, rail, caps, bags, shoes) sit inside the single `site/homepage` document. The AI must search both.
2. **Saving the homepage replaces the whole document**, and not in a transaction. An old copy can overwrite a newer edit or a stock count reduced by a sale. The MCP must never save this way.
3. **Prices are linked.** `syncHomePagePrices` copies a price to matching products elsewhere. A preview must list every product that will change.
4. **Image processing is off by default in production.** New products queue until `pnpm studio:worker` runs or `STUDIO_WORKER_ENABLED=true` is set. The AI must say "waiting for image processing", not "done".

## How it fits together

```
AI app
  | HTTPS, access token
  v
/api/mcp ---- LINØX sign-in (OAuth), checks the admin list on every request
  |
  v
Admin actions (src/lib/admin-actions/)
  |
  v
Existing stores: products, orders, homepage, lookbook, jobs
```

- **Endpoint:** `/api/mcp`, a Next.js route handler. No separate service to host.
- **Libraries:** `mcp-handler` 2.x, `@modelcontextprotocol/server` 2.x, `@modelcontextprotocol/ext-apps` 2.x and `zod` 4. The handler serves the 2026-07-28 MCP version and falls back for 2025-era clients.
- **Shared actions:** logic now inside the admin route handlers moves to `src/lib/admin-actions/`. The admin routes and the MCP call the same functions, so the rules cannot drift apart.

## Tools

Names are short and describe the task. Read tools are marked read-only; tools that delete are marked destructive.

| Tool | What it does | Visual |
|---|---|---|
| `store_overview` | Sales, orders by stage, low stock, stuck jobs | Tiles and bars |
| `find_products` | Search both product stores | Photo cards |
| `find_orders` | Search by number, name or stage | List with stage markers |
| `show_order` | One order in full | Tracking line, items, messages |
| `change_products` | Price, discount, stock, sizes, publish, archive, delete | Before and after |
| `change_order` | Stage, delivery date, courier details | Tracking line, before and after |
| `message_customer` | Message on an order | Email preview |
| `log_order` | Record an offline paid order | Receipt preview |
| `add_product` | Create an unpublished product | Product card |
| `start_upload` | One-time photo upload link | Upload card |
| `show_page` / `change_page` | Homepage and lookbook | Section preview, before and after |
| `show_jobs` / `run_job` | Image processing and pre-made looks | Progress bars |
| `apply_change` | Save an ordinary change after a yes | Result card |

Every `change_*`, `message_customer`, `log_order`, `add_product` and `run_job` call only **prepares** a change. It saves nothing to the store.

Definitions: sales are paid orders by `paidAt`, in Lagos time. Low stock is 5 pieces or fewer, matching the storefront's "pieces left" label. If the 500-order read limit is reached, the overview says its totals are partial.

## Approving changes

Preparing a change stores a proposal: the exact edit, the before and after, who asked, and the version it was based on. It expires after 15 minutes and works once. If the data changed in the meantime, it is refused and the AI prepares a fresh one.

**Ordinary changes:** price, discount, stock, sizes, publishing, archiving, text edits, courier details with no email. The admin clicks Save on the card, or says yes and the AI calls `apply_change`.

**Sensitive changes:** the AI cannot approve these itself.
- Deleting anything, or resetting a page
- Anything that emails a customer
- Logging an offline order as paid
- Jobs that use paid AI credits
- Changing more than 10 products at once

These are approved in one of two ways:
- **Card button.** It calls a tool hidden from the AI, using a one-time code sent only to the card.
- **LINØX approval page.** Used where cards are missing. The admin opens a link, signs in, sees the same preview and approves.

Hiding the tool and code from the AI relies on the AI app following the MCP Apps rules. If the server cannot confirm that an app supports cards, it does not offer the hidden tool and uses the approval page. For 2025-era clients, card support is recorded against the connection when they connect.

## Visuals

One set of card designs, using LINØX colours and type, readable in light and dark, on phone and desktop. Each result carries:

1. **Text**, always: a short, complete summary, so nothing depends on the visual.
2. **Card**, if supported: an HTML card bundled with its own code. Photos load only from the LINØX address.
3. **Picture**, if cards are not supported: the same layout drawn by the server as a PNG with `next/og`. It needs a bundled font file that includes ₦.
4. **Link**, if cards are not supported: a signed-in LINØX page showing the same view.

Cards have readable labels, keyboard access and clear loading, empty, expired and error states. Colour is never the only signal.

## Sign-in and security

- **Sign-in:** the admin adds the LINØX address in the AI app, signs in with the usual LINØX account, and approves a page naming the app and what it can do.
- **Standards:** OAuth 2.1 with PKCE, resource metadata, exact redirect matching and tokens valid only for this server. Client ID Metadata Documents come first. Dynamic registration is kept for older apps, with rate limits.
- **Client metadata fetches:** HTTPS only, private network addresses blocked, small size and time limits.
- **Tokens:** random values, stored only as hashes. Access lasts 1 hour. Refresh lasts 30 days, changes on each use, and reuse of an old one ends the connection.
- **Admin check:** repeated on every request, including disabled accounts. Removing someone from the admin list stops their AI at once.
- **Permissions:** `admin:read` and `admin:write`, so a connection can be view-only.
- **Connected apps:** a new admin panel section to see and disconnect apps.
- **Off switch:** the MCP is off unless `MCP_ENABLED=true`.
- **Customer text:** names, addresses and notes are returned as labelled data, never as instructions. Approval rules hold even if the AI is fooled.
- **Customer privacy:** order data goes to whichever AI company the admin uses. Lists show name, order number and stage only. Email, phone and address appear only when one order is opened.
- **Rate limits:** use the shared Firestore limiter in `src/lib/durable-rate-limit.ts`.

New Firestore collections: `mcp_clients`, `mcp_codes`, `mcp_grants`, `mcp_tokens`, `mcp_proposals`, `mcp_uploads` and `mcp_activity`. Browsers cannot read them, because the current rules already deny unknown collections. Short-lived records also carry an expiry that is checked in code.

## Changes to existing code

- **Targeted homepage edits:** a new transactional update changes only the requested fields, with the same clean-up and price linking as today.
- **Stale-save protection:** the admin panel sends the version it loaded. If someone edited the homepage or lookbook since, the save is refused with a clear message to reload. If only stock changed because of a sale, the edits save and the sold stock count is kept. Without this, an open admin tab could undo the AI's work.
- **Unpublished creation:** product creation gains a published setting. The admin panel keeps publishing at once; the MCP always creates unpublished.
- **Order lookup:** search by order number, such as `LNX-2612-123456`. If a short number matches several orders, the AI asks which one.

## Photos

AI apps do not reliably pass chat photos to an MCP. The admin can give a public image link or open a one-time upload page, valid for 15 minutes. Links get the same network protections as client metadata. Files are checked by content, not name. The upload page shrinks large photos in the browser before sending, to stay within the host's request limit.

## Errors and history

- Errors say what happened, whether anything was saved, and what to do next.
- If an order saves but its email fails, the card says exactly that.
- Bulk changes report each product separately if any fail.
- `mcp_activity` records who, which app, what changed, before and after, and the result. It never stores tokens or customer contact details. It appears in the admin panel and is kept for 12 months.

## Build order

Each stage is usable on its own.

1. **Everyday work:** sign-in, connected apps, approvals, history, overview, finding and editing products, orders and messages, cards and fallbacks, stale-save protection.
2. **Content:** new products, photo uploads, homepage, lookbook.
3. **Studio:** image jobs and pre-made looks.

The working tree currently holds many uncommitted edits to the same files. Those should be committed before stage 1 starts.

## Testing

- **Automated:** each action, linked prices, stale and expired proposals, double approval, token expiry and reuse, removed admins, view-only connections, blocked network addresses, and customer text that tries to give orders.
- **Proof of safety:** a test for each sensitive change showing the AI-visible tools cannot complete it.
- **Real apps:** Claude, ChatGPT, one app without cards, and MCP Inspector. For each, record sign-in, reading, an ordinary change, a sensitive change and the visual shown. An app is called supported only after it passes.
- **Test data:** a separate test database, with email sending turned off.

## Known limits

- Card support varies and must be tested in each AI app.
- Google limits custom apps in the Gemini app to adults in the US, in English.
- Some AI plans or workplace settings may not allow custom MCP servers.
- Offline orders logged through the admin panel do not reduce stock today. The MCP will behave the same and say so on the preview.

## Left to the builder

File layout inside `admin-actions`, exact card spacing, wording of tool descriptions, how cards are bundled, and test file structure.
