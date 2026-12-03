// LOCAL SIMULATION ONLY (served by `server.mjs --local-sim`; the route does not exist in
// real mode). Stands in for Shopify's App Bridge (cdn.shopify.com/shopifycloud/app-bridge.js)
// with the few calls Nile M0 uses. Its tokens are signed by the local server with a random
// secret; they prove nothing about Shopify.
(function () {
  var toastBox;
  window.shopify = {
    __simulated: true,
    config: { apiKey: document.querySelector('meta[name="shopify-api-key"]').content, shop: 'nile-m0-sim.myshopify.com', locale: new URLSearchParams(location.search).get('locale') || 'ar' },
    idToken: function () { return fetch('/__sim/token').then(function (r) { return r.json(); }).then(function (j) { return j.token; }); },
    toast: {
      show: function (msg) {
        if (!toastBox) { toastBox = document.createElement('div'); toastBox.style.cssText = 'position:fixed;bottom:16px;left:50%;transform:translateX(-50%);z-index:99'; document.body.appendChild(toastBox); }
        var t = document.createElement('div'); t.textContent = msg;
        t.style.cssText = 'background:#1a1a1a;color:#fff;padding:8px 14px;border-radius:8px;margin-top:6px;font:14px system-ui';
        toastBox.appendChild(t); setTimeout(function () { t.remove(); }, 3000);
      },
    },
  };
})();
