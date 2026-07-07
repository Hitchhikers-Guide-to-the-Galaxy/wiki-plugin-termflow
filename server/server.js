// wiki-plugin-termflow — server-side component
//
// Intentionally a no-op. TermFlow is a client-side coordinator: it gates and
// runs steps owned by other plugins, and evaluates shell guards through the
// local-first terminal service (wiki-plugin-terminal's FastAPI /terminal/check).
// There is nothing to register on the wiki node server; on public servers the
// workflow item degrades to a plain display.
//
// CommonJS on purpose (see sibling server/package.json): wiki-server's older
// require() loader throws ERR_REQUIRE_ESM on an ESM server.js, and swallows it,
// so even this no-op must be CJS to load cleanly on every Node / wiki version.

const startServer = params => {}

module.exports = { startServer }
