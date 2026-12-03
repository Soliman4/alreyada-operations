// Preloaded into every test suite by run.mjs (--import). Local tests only.
//
// The suites block Node's event loop with synchronous `wrangler d1 execute` calls. While
// blocked, a pooled keep-alive socket to the local Worker or mock can be closed by the
// server's idle timeout, and the next fetch is written onto that dead socket
// ("other side closed", UND_ERR_SOCKET). Such a request never reached the server, so it is
// retried once on a fresh connection. Any other error is passed through unchanged.
const realFetch = globalThis.fetch;
const isLocal = input => /^http:\/\/127\.0\.0\.1:\d+\//.test(typeof input === "string" ? input : input?.url || "");

globalThis.fetch = async function fetchWithStaleSocketRetry(input, init) {
  try {
    return await realFetch(input, init);
  } catch (error) {
    const code = error?.cause?.code;
    if (isLocal(input) && (code === "UND_ERR_SOCKET" || code === "ECONNRESET")) {
      return realFetch(input, init);
    }
    throw error;
  }
};
