# Nile App: preview environments

Branch: `nile-preview`, based on `nile-p1-impl` (`48222a4`, PR #2). Updated 3 Dec 2026.

Nile App has two preview environments. Both use **only synthetic demo data**.

| Environment | Purpose | Backend | Data |
|---|---|---|---|
| **Local Preview** | Review the UI in a normal browser | Real Worker code run locally (`wrangler dev --local`), a throwaway local database and a local Shopify mock | Mock |
| **Shopify Dev Store Preview** | Review the UI inside Shopify Admin, as a merchant sees it | The same local backend in `--shopify-preview` mode, reached through a temporary HTTPS tunnel | Mock |
| **Production** | Real merchant operations | Worker `alreyada-delivery-api`, D1 `alreyada-delivery-db` | **Never touched by either preview** |

Neither preview connects to the production or staging Worker or database. Neither uses the production app (`alreyada-checkout-app`, client ID `460e572f…`) or its credentials.

---

## 1. Local Preview

**Run it (bash, or PowerShell with `;` instead of `&&`):**
```bash
npm ci --workspace extensions/app-home
cd delivery-api && npm ci
node test/preview/local-demo/server.mjs
```
Then open `http://127.0.0.1:8800/board?as=admin&lang=ar`. Full details, demo users and screen URLs: `delivery-api/test/preview/local-demo/README.md`.

**Verified in a clean cloud container (3 Dec 2026):**
- **Screens:** 12 of 12 load in headless Chromium, with no JavaScript errors and no failed API calls. Finance is correctly refused the board.
- **Workflows:** 13 of 13 checks pass:
  - holiday add, with sales refused;
  - change log;
  - order claim;
  - confirmation refused while an item is missing;
  - exception request, with sales refused when approving;
  - supervisor approval;
  - confirmation accepted, with the order at stage `confirmed`;
  - board permissions.
- **Network:** the only request leaving 127.0.0.1 is the Polaris script from `cdn.shopify.com`. It loads styling only and sends no data.

---

## 2. Shopify Dev Store Preview

### 2.1 How it is isolated

```
Shopify Admin (development store) ── "Nile App" (NEW app, shopify.app.nile-preview.toml)
        │ App Home extension, served by `shopify app dev`
        │ session token (aud = Nile App client ID)
        ▼
backend.js picks the backend (fail-closed)
   aud = production client ID → production Worker   (only the existing production app)
   any other app              → NILE_PREVIEW_API, or NO backend if it is empty
        │
        ▼  HTTPS tunnel (temporary)
local-demo/server.mjs --shopify-preview  (127.0.0.1:8800)
   allow-listed /api routes · CORS · Shopify token swapped for a demo employee
        ▼
real Worker code, locally (wrangler dev --local) + throwaway database + Shopify mock
```

**Guards (covered by `npm test`, suite `preview-guards`, 19 checks):**
- **Production Worker:** only the production app's tokens are routed to it. A preview app can never be pointed at the production or staging Worker.
- **No backend configured:** if `NILE_PREVIEW_API` is empty, the preview shows a setup message and sends nothing.
- **Committed address:** must stay empty. Before committing, run `set-preview-backend.mjs --clear`.
- **Preview backend:** refuses tokens from the production app. With `NILE_PREVIEW_CLIENT_ID` set, it also refuses tokens from any other app.
- **Preview app config:** `shopify.app.nile-preview.toml` is a separate app called "Nile App". It has:
  - only the App Home extension (`extension_directories`), with no checkout, discount or function extensions;
  - no webhooks;
  - no Admin API scopes.
- **Production config:** `shopify.app.toml` is unchanged.
- **Banner:** a "Nile App preview · demo data only" banner, with a demo-employee switch, is shown on every screen. The production app never shows it.

**Simulated end to end in the cloud container:** 15 of 15 checks pass. Shopify Admin was simulated by loading the real App Home from another origin with a non-production session token. Covered:
- cross-origin calls to the preview backend;
- the banner;
- demo orders on the board;
- the role switch, where Finance is then refused the board;
- another app's token refused;
- production routing unchanged;
- all screens load.

The unconfigured case (no backend address) shows the setup message and makes no request.

### 2.2 Where to run it
**Not in this Claude cloud session, and not on the infected Windows PC.** This cloud container cannot reach:
- `shopify.dev`;
- `accounts.shopify.com`, `partners.shopify.com`, `dev.shopify.com` or `admin.shopify.com`;
- `cdn.shopify.com`;
- any tunnel service.

The proxy refused every one of them. Use a **clean machine** that can open a public HTTPS tunnel. The recommended choice is **GitHub Codespaces** on this branch:
- it is a fresh cloud Linux VM;
- it has Node;
- it can publish a forwarded port over HTTPS.

A clean personal computer also works.

### 2.3 Step-by-step

> Shopify's dashboard labels change often, and its documentation could not be read from the container. Steps marked *(check labels)* follow the current Dev Dashboard flow as far as known.

**A. Development store**
1. Sign in at **dev.shopify.com** with the account that will own Nile App.
2. Open **Dev stores → Create store** *(check labels)*. Name it, for example `nile-preview-store`. Choose the developer-preview plan if asked.
3. Requirements:
   - it is a **development store** (never a live merchant store);
   - it has no real customers or orders;
   - no products or test data are needed, because the preview reads demo data from the mock backend.
4. Optional: to review the Arabic layout, set your Shopify account language to Arabic. App Home follows the Admin language.

**B. The new Nile App**

Use one of the two options below.
- **Option 1, Dev Dashboard (recommended, keeps the committed config intact):**
  1. Open **Apps → Create app** *(check labels)* and name it **Nile App**.
  2. Copy its **Client ID**.
  3. In `shopify.app.nile-preview.toml`, replace `REPLACE_WITH_NEW_NILE_APP_CLIENT_ID` with it.
  4. Never use the client ID or secret of `alreyada-checkout-app`.
- **Option 2, CLI:**
  1. Run `shopify app config link --config nile-preview` and choose to create a **new** app named Nile App.
  2. The CLI rewrites `shopify.app.nile-preview.toml`. Restore every line except the new `client_id`, using `git diff`.
  3. Run `npm test -- preview-guards` in `delivery-api` to confirm the file is still safe.

**Distribution:**
- Dev-store testing does not require choosing a distribution method.
- App Home is an embedded Admin extension, so it works on development stores.
- When Nile App later goes to real merchants, choose **custom distribution** for a single store or public for the App Store. That is a separate decision, with its own review *(check labels)*.

**C. Run the preview (three terminals in the Codespace or clean machine)**
```bash
# once
git clone https://github.com/Soliman4/alreyada-operations && cd alreyada-operations
git checkout nile-preview
npm ci --workspace extensions/app-home
(cd delivery-api && npm ci)
npm install -g @shopify/cli@latest
```
```bash
# terminal 1: the mock backend (demo data only)
cd delivery-api
NILE_PREVIEW_CLIENT_ID=<Nile App client ID> node test/preview/local-demo/server.mjs --shopify-preview
```
```bash
# terminal 2: publish port 8800 over HTTPS
#   Codespaces: Ports tab → port 8800 → Port visibility: Public → copy the https://…app.github.dev address
#   or:          cloudflared tunnel --url http://127.0.0.1:8800
# then point the preview at it:
node delivery-api/test/preview/local-demo/set-preview-backend.mjs https://<tunnel-address>
```
```bash
# terminal 3: the App Home inside Shopify Admin
shopify app dev --config nile-preview --store <dev-store>.myshopify.com
# sign in when the CLI shows a login link; press "p" to open the preview; install Nile App on the dev store
```
4. **Open the app:** in the dev store's Admin sidebar, choose **Nile App**. The orange "Nile App preview · demo data only" banner confirms the isolation. Use **View as demo employee** in that banner to switch roles.
5. **When finished:**
   1. Stop all three terminals.
   2. Close the tunnel or set port 8800 back to Private.
   3. Run `node delivery-api/test/preview/local-demo/set-preview-backend.mjs --clear`.

**Never run:**
- `shopify app deploy`, unless you separately approve deploying the **preview** app;
- `shopify app config use`;
- any `wrangler deploy` or remote `wrangler d1` command.

**Tunnel exposure:** while the tunnel is up, anyone with its address can read the **synthetic** demo data. Session tokens are not signature-checked, because the preview has no Shopify secret. Keep sessions short.

---

## 3. What you can test (both environments)

| Screen | What to try | Suggested demo employee |
|---|---|---|
| Manager board | KPIs, 9 stage columns, search by order number, method filter, SLA split, team workload; delays shown as indicators | admin, supervisor, salesmanager; finance is refused |
| My Work | Summary tiles (assigned, overdue, due soon, high priority, approvals), role queues, approvals card | supervisor (approvals), sales, warehouse, branch, shipping |
| Orders | List, overall status (open, closed, cancelled, returning), stage and SLA badges | admin |
| Order page | Journey with the source of each stage; claim, assign, contact log; 9-item confirmation; exception request → approval → confirm; cancellation risk → retained or cancel approved; method choice; GDL booking on the calendar; branch pickup reserve, ready and handover; notes | sales (#7001, #7002, #7004), supervisor (#7005), branch (#7009), admin (#7007) |
| Delivery | Shared calendar and capacity, bookings, routes and areas (add, edit, deactivate) | admin, shipping |
| Team | Activate pending employees, change role (including the 5 new Nile roles) and branch, rename | admin (try `pending`) |
| Settings | Working hours; holidays (add, edit, remove; multi-day, such as Eid); settings change log; sync modes, rates and branches (mock only) | admin |

**Workflows:**
- **Confirmation SLA:** working hours with holidays skipped. Delays are indicators only; no tickets are created.
- **Exceptions:** an exception approved by someone other than the requester; self-approval is refused.
- **Permissions:** every role is enforced by the Worker, and refusals are logged.
- **GDL:** stock gate → booking → delivered or failed.
- **Express:** scheduling → driver → delivered.
- **POS branch pickup:** stock at location → reserve → scan → collected; an unpaid order needs a supervisor override.
- **Cancellation risk:** Retention outcome.

## 4. Still needs real Shopify or backend integration
- **Real orders and customers:** the Shopify order intake (webhooks and poll) from a real store. The preview uses the mock's synthetic orders, not the dev store's orders.
- **Real identity:** the real employee from the Shopify session. The preview swaps the token for a demo employee and does not verify it.
- **Token exchange:** token exchange and offline tokens for the new Nile App, plus its own client secret in a Worker. This needs a decision on which Worker serves Nile App: the current production Worker only accepts the production app's client ID (`env-guards.js`).
- **Writes to Shopify:**
  - note and tag sync;
  - pickup and delivered fulfillments;
  - inventory at locations;
  - "ready for pickup" notifications.

  All of these go to the local mock only.
- **"Open in Shopify" links:** they point to a fake shop.
- **Shipday, Odoo, Respond, carriers, payments and email:** none are connected (P6, each behind a flag).
- **Not built yet (later phases):** tickets, returns and refunds, the Express booking with trips, the knowledge base, and Nile branding within Polaris.
- **Releases:** migrations 010 and 011, and the Worker and app releases, each need separate approval (`delivery-api/ops/release-010.md`, `release-011.md`).

## 5. Test status
- `cd delivery-api && npm test`: **349/349**, run twice in a row in a clean cloud container. The suites are acceptance 59, enhancements 69, phase1 55, nile010 52, nile011 87, env-guards 8 and preview-guards 19.
- **Harness fix:** suites now preload `test/fetch-retry.mjs`, and the Shopify mock keeps idle connections open longer. Without these, nile011 failed intermittently with "other side closed" on the untouched `nile-p1-impl` commit too. The cause was a socket closed while synchronous `wrangler` calls blocked the event loop.
- **Not yet done:**
  - `shopify app dev` has not been run, because Shopify hosts are blocked from the container;
  - the UI has not been seen inside real Shopify Admin;
  - `shopify app build` has not been run with the Shopify CLI.
