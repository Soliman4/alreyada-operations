// Nile App M0: browser checks in a LOCAL SIMULATION of Shopify Admin (headless Chromium).
// NOT a Shopify test: the "Admin" page is a stand-in served by Playwright at the
// https://admin.shopify.com origin (requests intercepted; nothing goes to Shopify), so the
// browser enforces the real frame-ancestors rule against that origin.
//
//   node nile-m0/server.mjs --local-sim --no-worker      (terminal 1)
//   node nile-m0/test/m0-browser.mjs [screenshot-dir]     (terminal 2)
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const APP = "http://127.0.0.1:8830";
const SHOP = "nile-m0-sim.myshopify.com";
const OUT = process.argv[2] || null;
if (OUT) fs.mkdirSync(OUT, { recursive: true });

let pass = 0, fail = 0;
const ok = (name, cond, detail = "") => { cond ? pass++ : fail++; console.log(`${cond ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`); };
const token = async () => (await (await fetch(`${APP}/__sim/token`)).json()).token;

const adminShell = (src, label) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>
body{margin:0;font:13px system-ui;background:#f1f1f1;height:100vh;display:flex;flex-direction:column}
.bar{background:#1a1a1a;color:#fff;padding:8px 12px}.bar b{color:#ffb020}
.wrap{flex:1;display:flex}.side{width:200px;background:#ebebeb;padding:10px;color:#444}
iframe{flex:1;border:0;background:#fff}
@media(max-width:700px){.side{display:none}}
</style></head><body><div class="bar"><b>LOCAL SIMULATION</b> · ${label} · not Shopify Admin</div>
<div class="wrap"><div class="side">Simulated Admin<br>Apps › Nile App</div><iframe id="app" src="${src}"></iframe></div></body></html>`;

// Chromium's Local Network Access check stops a public origin from framing 127.0.0.1. In the
// real setup the app is served through a public HTTPS tunnel, so only this simulation
// artefact is switched off. CSP (frame-ancestors) enforcement is unaffected.
const browser = await chromium.launch({ args: ["--disable-features=LocalNetworkAccessChecks,PrivateNetworkAccessForNavigations,BlockInsecurePrivateNetworkRequests"] });
async function open({ origin = "https://admin.shopify.com", appPath = "/board", width = 1440, height = 900, mobile = false, lang = "ar", label = "desktop" }) {
  const ctx = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: OUT ? 2 : 1 });
  const page = await ctx.newPage();
  const requests = [];
  page.on("request", r => requests.push(r.url()));
  await ctx.route("https://cdn.shopify.com/**", r => r.abort());
  const src = `${APP}${appPath}?embedded=1&shop=${SHOP}&host=c2ltdWxhdGVk&locale=${lang}&id_token=${await token()}`;
  await ctx.route(`${origin}/**`, r => r.fulfill({ status: 200, contentType: "text/html", body: adminShell(src, label) }));
  await page.goto(`${origin}/store/nile-m0-sim/apps/nile-app${appPath}`, { waitUntil: "load" });
  const frame = await (await page.waitForSelector("#app")).contentFrame();
  return { ctx, page, frame, requests };
}
const shot = async (page, name) => { if (OUT) await page.screenshot({ path: path.join(OUT, `${name}.png`) }); };

// 1. Desktop, Arabic, framed by the (simulated) admin.shopify.com origin
{
  const { ctx, page, frame, requests } = await open({});
  await frame.waitForSelector(".chip.ok", { timeout: 10000 }).catch(() => {});
  ok("app renders inside the frame from https://admin.shopify.com", await frame.locator(".app .nav").count() === 1);
  ok("session token verified by the server (simulated App Bridge)", await frame.locator(".top .chip.ok").count() === 1);
  ok("Arabic is RTL", await frame.evaluate(() => document.documentElement.dir) === "rtl");
  await frame.evaluate(() => document.fonts.ready);
  const font = await frame.evaluate(() => ({ ok: document.fonts.check("700 16px Cairo"), fam: getComputedStyle(document.body).fontFamily, loaded: [...document.fonts].filter(f => f.family.replace(/"/g, "") === "Cairo" && f.status === "loaded").length }));
  ok("Cairo font loaded from this server", font.ok && font.loaded > 0 && /Cairo/.test(font.fam), `${font.loaded} faces loaded`);
  ok("id_token removed from the frame address after load", !frame.url().includes("id_token"), frame.url().replace(/^.*\?/, "?"));
  await shot(page, "1-desktop-ar-board");

  // internal navigation without a page reload
  await frame.evaluate(() => { window.__noReload = 1; });
  await frame.locator(".nav a[href='/orders']").click();
  await frame.waitForSelector("table.stack");
  ok("internal navigation (sidebar → Orders) without reload", new URL(frame.url()).pathname === "/orders" && await frame.evaluate(() => window.__noReload === 1));
  await frame.locator("table.stack a[href='/orders/N1042']").click();
  await frame.waitForSelector(".journey");
  ok("order page opens from the list", new URL(frame.url()).pathname === "/orders/N1042");

  // language switch stays on the same page
  await frame.locator(".top .btn").click();
  ok("switch to English: LTR, same page, no reload", await frame.evaluate(() => document.documentElement.dir) === "ltr" && new URL(frame.url()).pathname === "/orders/N1042" && await frame.evaluate(() => window.__noReload === 1));
  ok("English text shown", (await frame.locator(".top h1").textContent()).includes("Order page"));
  await shot(page, "2-desktop-en-order");

  // back / forward
  await frame.evaluate(() => history.back());
  await frame.waitForFunction(() => location.pathname === "/orders");
  ok("browser back returns to Orders", await frame.locator("table.stack").count() === 1);
  await frame.evaluate(() => history.forward());
  await frame.waitForFunction(() => location.pathname === "/orders/N1042");
  ok("browser forward returns to the order", await frame.locator(".journey").count() === 1);

  // refresh of the frame itself (no new id_token: served because shop = the pinned shop)
  await frame.evaluate(() => location.reload());
  await page.waitForTimeout(800);
  const f2 = page.frames().find(f => f.url().startsWith(APP));
  await f2.waitForSelector(".journey", { timeout: 10000 }).catch(() => {});
  ok("frame refresh keeps the page and the language", await f2.locator(".journey").count() === 1 && await f2.evaluate(() => document.documentElement.dir) === "ltr");
  ok("session re-verified after refresh (fresh token from App Bridge)", await f2.waitForSelector(".top .chip.ok", { timeout: 10000 }).then(() => true).catch(() => false));
  const noOverflow = await f2.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
  ok("desktop: no horizontal page scroll", noOverflow);

  const outside = requests.filter(u => !u.startsWith(APP) && !u.startsWith("https://admin.shopify.com/") && !u.startsWith("https://cdn.shopify.com/"));
  ok("no requests outside the app server and the simulated Admin", outside.length === 0, outside.slice(0, 3).join(", "));
  ok("no request to any workers.dev / Cloudflare host", !requests.some(u => /workers\.dev|cloudflare/i.test(u)));
  await ctx.close();
}

// 2. Deep link + diagnostics page
{
  const { ctx, page, frame } = await open({ appPath: "/orders/N1044", lang: "en", label: "deep link" });
  await frame.waitForSelector(".journey");
  ok("deep link /orders/N1044 opens the order directly", (await frame.locator(".card h2").first().textContent()).includes("N1044"));
  await frame.evaluate(() => { history.pushState(null, "", "/m0" + location.search); dispatchEvent(new PopStateEvent("popstate")); });
  await frame.waitForSelector(".kv");
  await frame.waitForFunction(() => document.body.innerText.includes("verified"), null, { timeout: 10000 }).catch(() => {});
  ok("M0 diagnostics page shows the verified shop", (await frame.locator(".view").textContent()).includes(SHOP));
  await shot(page, "3-desktop-en-m0-diagnostics");
  await ctx.close();
}

// 3. Phone widths
for (const [lang, appPath, name] of [["ar", "/board", "4-phone-ar-board"], ["en", "/mywork", "5-phone-en-mywork"], ["ar", "/orders/N1041", "6-phone-ar-order"]]) {
  const { ctx, page, frame } = await open({ width: 390, height: 844, mobile: true, lang, appPath, label: "phone" });
  await frame.waitForSelector(".view .card, .view .kpis");
  const m = await frame.evaluate(() => ({ dir: getComputedStyle(document.querySelector(".nav")).flexDirection, over: document.documentElement.scrollWidth - document.documentElement.clientWidth }));
  ok(`phone ${lang} ${appPath}: sidebar becomes a top strip, no page overflow`, m.dir === "row" && m.over <= 1, `flex=${m.dir} overflow=${m.over}px`);
  await shot(page, name);
  await ctx.close();
}

// 4. Untrusted framing: another origin must not be able to show the app
{
  const msgs = [];
  const { ctx, page, frame } = await open({ origin: "https://evil.example", label: "UNTRUSTED origin" });
  page.on("console", m => msgs.push(m.text()));
  await frame.evaluate(() => 0).catch(() => {});
  await page.reload({ waitUntil: "load" });
  await page.waitForTimeout(1500);
  ok("browser reports the frame-ancestors refusal", msgs.some(t => /frame-ancestors/.test(t)), (msgs.find(t => /frame-ancestors/.test(t)) || "").slice(0, 120));
  const fr = page.frames().find(f => f !== page.mainFrame());
  const rendered = await fr.locator(".app").count().catch(() => 0);
  ok("framing from https://evil.example is blocked by the browser (CSP frame-ancestors)", rendered === 0, `frame url: ${fr.url().slice(0, 40)}`);
  await shot(page, "7-untrusted-origin-blocked");
  await ctx.close();
}

// 5. A rejected token is not framed either
{
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await ctx.route("https://admin.shopify.com/**", r => r.fulfill({ status: 200, contentType: "text/html", body: adminShell(`${APP}/board?shop=${SHOP}&id_token=bad.token.value`, "bad token") }));
  await page.goto("https://admin.shopify.com/store/x/apps/nile-app", { waitUntil: "load" });
  await page.waitForTimeout(1000);
  const frame = await (await page.$("#app")).contentFrame();
  ok("invalid id_token: page refused and not framed", await frame.locator(".app").count().catch(() => 0) === 0);
  await ctx.close();
}

await browser.close();
console.log(`\n${pass} passed, ${fail} failed (LOCAL SIMULATION — not Shopify)`);
process.exit(fail ? 1 : 0);
