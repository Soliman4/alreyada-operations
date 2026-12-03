# Nile App: local demo preview

The local demo shows the real Nile App screens in your browser, with demo data, entirely on your computer.

**No connections:**
- no Shopify app;
- no Cloudflare account;
- no staging or production Worker;
- no staging or production database;
- no real credentials.

**Reset:** demo data is rebuilt on every start, so anything you change is gone after a restart.

## Run it (Windows PowerShell)
```powershell
cd C:\Nile-Projects\alreyada-operations
npm ci --workspace extensions/app-home      # once: the UI's packages (Preact)
cd delivery-api
npm ci                                      # once: wrangler (local runtime + esbuild)
node test/preview/local-demo/server.mjs     # start; Ctrl+C stops everything
```

## How it works
| Port | What | Notes |
|---|---|---|
| `127.0.0.1:8800` | `server.mjs`: the page, the UI bundle, demo sign-in, `/api` proxy | The proxy forwards **only** the 40 routes the App Home uses (`ALLOW` in `server.mjs`); any other path returns 404. Token exchange is answered here and never reaches Shopify |
| `127.0.0.1:8797` | The **real Worker code**, run locally by `wrangler dev --local` | `wrangler.local-demo.jsonc`: no account, no cron, a throwaway local database in `delivery-api/.state/local-demo` (git-ignored, deleted on every start) |
| `127.0.0.1:8798` | Local mock of the Shopify Admin API (`test/shopify-mock.mjs`) | The Worker's Shopify calls go here (`ALLOW_TEST_MOCK`) |

**Database:** built from the repository's migrations (schema, 001–011) plus `demo-data.mjs`.

**Demo sign-in:**
- tokens are signed with a random secret created at each start and kept only in memory and in the git-ignored state folder;
- the audience is `nile-local-demo`, not any real Shopify app.

**Isolation guards:**
- **API address:** the page sets the UI's API address to itself (`127.0.0.1:8800`).
- **Blocked requests:** the page blocks any `fetch` to another origin and logs it in the browser console.

## Demo users (`?as=` or the selector in the demo bar)
| `as` | Role |
|---|---|
| `admin` | Admin |
| `supervisor` | Supervisor (team leader) |
| `sales` | Sales |
| `sales2` | Sales |
| `warehouse` | Warehouse |
| `branch` | Branch staff (Abbas) |
| `shipping` | Shipping team |
| `finance` | Finance |
| `retention` | الاحتفاظ بالعملاء |
| `salesmanager` | Sales manager |
| `pending` | Not activated |

## Screens
All URLs start with `http://127.0.0.1:8800`. Language: `&lang=ar` or `&lang=en`, or use the button in the demo bar.

| Screen | URL |
|---|---|
| Manager board | `/board?as=admin` |
| My Work: approvals card | `/?as=supervisor` |
| My Work: sales queues | `/?as=sales` |
| Orders list | `/orders?as=admin` |
| Order page: approved-exception flow | `/orders/7004?as=sales` |
| Order page: new, unclaimed order | `/orders/7001?as=sales` |
| Order page: overdue confirmation | `/orders/7002?as=sales` |
| Order page: booked today | `/orders/7007?as=admin` |
| Order page: pickup at a branch | `/orders/7009?as=branch` |
| Order page: cancellation risk | `/orders/7005?as=supervisor` |
| Delivery: calendar, routes, areas | `/delivery?as=admin` |
| Team | `/employees?as=admin` |
| Settings: hours, holidays, change log | `/settings?as=admin` |

## Limitations
- **Polaris needs internet.** The Polaris components load from `cdn.shopify.com/shopifycloud/polaris.js`, the same as inside Shopify Admin. The script itself is downloaded; no app data is sent. Without internet the screens render unstyled.
- **No Shopify Admin around the app.** Nothing shows the Admin sidebar menu; the demo bar replaces it.
- **No real Shopify order sync.**
  - Orders come from the local mock.
  - The Orders list also shows the mock's built-in test orders (#3001…).
  - "Open in Shopify" links lead to a fake shop.
  - Shopify sync and "Refresh from orders" act on the mock only.
- **Login is simulated:** pick a demo user; there is no Shopify login.
- **The data is local.** Changes last until you stop the server.
- **Not implemented yet** (later phases): tickets, returns and Express trips. Those screens do not exist yet.

## Shopify Dev Store Preview mode
`node test/preview/local-demo/server.mjs --shopify-preview` runs the same isolated backend for the new **Nile App** development-preview app inside Shopify Admin:
- **CORS** is answered, so the App Home can call the backend;
- **demo employee:** the Shopify user is replaced by the demo employee chosen in the app's preview banner;
- **production app refused:** session tokens from the production app are refused.

Point the app at the backend's HTTPS tunnel with `set-preview-backend.mjs`, and clear it before committing.

Full steps: [docs/NILE_PREVIEW_ENVIRONMENTS.md](../../../../docs/NILE_PREVIEW_ENVIRONMENTS.md).
