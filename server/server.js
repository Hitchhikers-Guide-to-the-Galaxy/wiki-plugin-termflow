// wiki-plugin-termflow — server-side component
//
// Intentionally a no-op. TermFlow is a client-side coordinator: it gates and
// runs steps owned by other plugins, and evaluates shell guards through the
// local-first terminal service (wiki-plugin-terminal's FastAPI /terminal/check).
// There is nothing to register on the wiki node server; on public servers the
// workflow item degrades to a plain display.

const startServer = params => {}

export { startServer }
