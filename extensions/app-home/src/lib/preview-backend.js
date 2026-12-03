// Address of the MOCK preview backend used only by the Nile App development preview
// (a Shopify app other than Alreyada Operations, on a development store).
// Empty means "no backend": the preview shows a setup message and sends nothing.
// Set it with:  node delivery-api/test/preview/local-demo/set-preview-backend.mjs <https-url>
// It can never be the production or staging Worker (see backend.js), and the
// production app ignores it completely.
export const NILE_PREVIEW_API = '';
