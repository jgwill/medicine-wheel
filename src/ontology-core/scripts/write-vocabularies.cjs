#!/usr/bin/env node
/**
 * Writes dist/vocabularies/<name>.json from the built TypeScript source
 * (dist/vocabularies.js), after tsc. Run by `npm run build`, so every published
 * copy is written from the code it ships with. tests/participation-vocabularies.test.ts
 * fails when a copy differs from the source.
 */
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf-8'));
const { vocabularyDocuments } = require(path.join(root, 'dist', 'vocabularies.js'));

const outDir = path.join(root, 'dist', 'vocabularies');
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

const documents = vocabularyDocuments();
for (const [name, doc] of Object.entries(documents)) {
  const file = path.join(outDir, `${name}.json`);
  fs.writeFileSync(file, JSON.stringify({ package: pkg.name, version: pkg.version, ...doc }, null, 2) + '\n');
}
console.log(`[ontology-core] wrote ${Object.keys(documents).length} vocabularies to dist/vocabularies at ${pkg.version}`);
