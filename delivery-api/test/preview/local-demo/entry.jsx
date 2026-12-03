// LOCAL DEMO entry: starts the real App Home (outside Shopify Admin) and adds the
// demo header (banner, screen links, role and language switches). Built by server.mjs.
import start from '../../../../extensions/app-home/src/AppHome.jsx';

await start();
globalThis.__demoHeader?.();
