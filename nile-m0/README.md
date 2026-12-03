# Nile App M0: embedded App Home (iframe) spike

M0 checks one question: can Nile App run as an **embedded App Home iframe** inside Shopify Admin with the original Nile design, while staying secure? The design means navy, local Cairo font, RTL/LTR, a custom sidebar, cards, tables and a responsive layout.

M0 is a spike, not M1:
- it uses synthetic data only;
- the Settings page is display only;
- the only backend call is a session-token check.

## What is here

| File | Role |
|---|---|
| `server.mjs` | Dependency-free Node server:<br>- serves the SPA and sets a CSP on every HTML route;<br>- provides `GET /api/m0/session`;<br>- starts the **existing Worker code** locally (`wrangler dev --local`, throwaway database) so the same token is verified there too. |
| `lib/security.mjs` | Session-token verifier (HS256, `exp`, `nbf`, `aud`, `iss`/`dest`, pinned shop, `sub`) and the CSP builder. |
| `web/` | The Preact SPA:<br>- Manager board, My work, Orders, Order page, Settings, and an M0 diagnostics page;<br>- `nile.css`, which is the prototype v0.5.0 CSS verbatim;<br>- Cairo fonts (OFL), the wordmark, and synthetic `data.js`. |
| `web/app-bridge-sim.js` | Stand-in for App Bridge, served **only** with `--local-sim`. |
| `dev.mjs` | Launcher for `shopify app dev --config nile-m0`:<br>- refuses the placeholder and production client IDs;<br>- creates `shopify.web.toml` only while running. |
| `shopify.web.m0.toml` | Template for the web process. It is not named `shopify.web.toml`, so the production config cannot discover it. |
| `wrangler.m0.jsonc` | Local-only Worker config: no account, routes or cron. |
| `../shopify.app.nile-m0.toml` | The **new** Nile App config:<br>- placeholder client ID;<br>- no scopes and no webhooks;<br>- `web_directories = ["nile-m0"]`. |
| `test/m0.test.mjs` | 85 local checks: token matrix on the server and the Worker, CSP on every route, start-up refusals, logs, secrets and isolation. |
| `test/m0-browser.mjs` | 24 checks in a **simulated** Admin in Chromium: framing allowed and blocked, navigation, refresh, back and forward, RTL/LTR, phone widths. |

## Security behaviour
- **Shop and user** come only from a verified session token, either the `id_token` on first load or `shopify.idToken()`.
- **Pinned shop:** the server accepts only the dev store given with `--store`.
- **Old app refused:** the production app's client ID is refused at start-up and in tokens.

CSP `frame-ancestors` for each case:

| Request | Result | `frame-ancestors` |
|---|---|---|
| Valid token, or the pinned shop with no token (frame reload) | App served | `https://<dev-store>.myshopify.com https://admin.shopify.com` |
| Invalid or expired token, or a token for another app or shop | **401** | `'none'` |
| Another shop | **403** | `'none'` |
| Direct visit | Static page with no app | `'none'` |
| Unknown route | **404** | `'none'` |

- **No wildcard** anywhere in `frame-ancestors`.
- **Scripts:** no inline scripts. Scripts load only from this server and `cdn.shopify.com` (App Bridge).
- **Cross-frame messages:** the app adds no `postMessage` sender or `message` listener. App Bridge alone talks to Admin.
- **Logs:** reason codes only. No tokens, secrets or raw user IDs.

## Run locally (no Shopify)
```bash
cd delivery-api && npm ci && cd ..
npm ci --workspace extensions/app-home
node nile-m0/test/m0.test.mjs
node nile-m0/server.mjs --local-sim --no-worker      # then, in a second terminal:
node nile-m0/test/m0-browser.mjs screenshots
```

## Run inside your development store (owner steps)

**Where to run it:** a **clean machine** only (never the infected PC), or GitHub Codespaces. You need Node 20+ and Git.

**A. Dev Dashboard** *(labels may differ slightly)*
1. Sign in at **https://dev.shopify.com** with the account that will own Nile App.
2. Create the store: **Dev stores → Create dev store**. Name it, for example, `nile-dev`. Its address is `nile-dev.myshopify.com`.
3. Create the app: **Apps → Create app → Start from Dev Dashboard** *(or "Create app manually")*.
   - Name it **Nile App**.
   - Do **not** select or reuse `alreyada-checkout-app`.
4. Open Nile App → **Settings** and copy the **Client ID**. You do not need to copy the secret: the Shopify CLI supplies it to the server during `shopify app dev`.

**B. Get the code (PowerShell)**
```powershell
git clone https://github.com/Soliman4/alreyada-operations
cd alreyada-operations
git fetch <path-to>\nile-m0.bundle nile-m0:nile-m0   # or: git fetch origin nile-m0, once pushed
git checkout nile-m0
cd delivery-api; npm ci; cd ..
npm ci --workspace extensions/app-home
npm install -g @shopify/cli@latest
```

**C. Put the client ID in the M0 config**
Edit `shopify.app.nile-m0.toml` and replace `REPLACE_WITH_NEW_NILE_APP_CLIENT_ID` with the Nile App Client ID. Then check it:
```powershell
node nile-m0/test/m0.test.mjs
```
All checks must pass. The suite refuses the old app's client ID in this file.

**D. Start M0 in the dev store**
```powershell
node nile-m0/dev.mjs --store nile-dev.myshopify.com
```
1. Sign in when the CLI shows a link.
2. Accept the CLI's update of the app URL. It uses a temporary Cloudflare quick tunnel: no account is needed, and it closes when you stop.
3. Press **p** to open the app, then **Install** on the dev store.
4. Open Nile App from the dev store's Admin sidebar. Then open **M0 checks**. It must show:
   - Mode = Shopify;
   - App Bridge loaded from `cdn.shopify.com`;
   - Session verified;
   - Shop = your dev store;
   - Verified by = nile-m0 server + existing Worker code.

**E. What to test and capture (screenshots)**
| # | Check |
|---|---|
| 1 | Nile App appears under **Apps** in the Admin sidebar, along with its menu items. |
| 2 | The app opens inside Admin with the navy and Cairo design, in Arabic RTL. |
| 3 | **English** switches to LTR on the same page. Switch back to Arabic. |
| 4 | The sidebar and the Admin menu items move between pages, and the Admin address bar follows. |
| 5 | Deep link: copy the Admin URL of an order page, open it in a new tab, and the same order opens. |
| 6 | Refresh with F5 on an order page: the same page comes back. |
| 7 | Back and forward in the browser work. |
| 8 | Narrow the window to phone width: the sidebar becomes a top strip. |
| 9 | Shopify mobile app (iOS/Android): open the dev store → Apps → Nile App. |
| 10 | DevTools → Network → the document request shows `Content-Security-Policy` with `frame-ancestors https://<store> https://admin.shopify.com`. Screenshot it. |
| 11 | In another tab, open `https://<tunnel-address>/board` with no shop. It shows "Open Nile App from inside Shopify Admin" and serves no app. |

**F. Stop and clean up:** press `Ctrl+C`. `dev.mjs` removes `nile-m0/shopify.web.toml`, and the tunnel closes.

**Never run:**
- `shopify app deploy`;
- `shopify app config use`;
- `wrangler deploy`, or any remote `wrangler d1` command.

M0 needs none of them.
