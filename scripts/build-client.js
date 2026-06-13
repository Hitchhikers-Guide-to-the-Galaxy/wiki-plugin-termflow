import * as esbuild from 'esbuild'
import fs from 'node:fs/promises'
import packJSON from '../package.json' with { type: 'json' }

const watch = process.argv.includes('--watch')
const version = packJSON.version
const now = new Date()

// Bundles src/client/termflow.js (+ its helpers) into client/termflow.js — the
// file wiki serves at /plugins/termflow/termflow.js. No third-party libraries,
// so the bundle is small; styles are injected at runtime via a <style> tag.

const ctx = await esbuild.context({
  entryPoints: ['src/client/termflow.js'],
  bundle: true,
  banner: { js: `/* wiki-plugin-termflow - ${version} - ${now.toUTCString()} */` },
  minify: !watch,
  sourcemap: true,
  logLevel: 'info',
  metafile: true,
  outfile: 'client/termflow.js',
})

if (watch) {
  await ctx.watch()
  console.log('Watching for changes...')
} else {
  const results = await ctx.rebuild()
  await ctx.dispose()
  await fs.writeFile('meta-client.json', JSON.stringify(results.metafile))
  console.log("\n  esbuild metadata written to 'meta-client.json'.")
}
