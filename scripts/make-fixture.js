#!/usr/bin/env node
/**
 * Writes the synthetic fixture export to /tmp/fixture-export/ (or OUT_DIR).
 * Usage: node scripts/make-fixture.js
 *        npm run make-fixture
 */
import fs from 'node:fs';
import path from 'node:path';
import { buildFixture } from './fixtures/fixture.js';

const outDir = process.env.OUT_DIR || '/tmp/fixture-export';
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

const files = buildFixture();
for (const [name, data] of Object.entries(files)) {
  fs.writeFileSync(path.join(outDir, name), JSON.stringify(data, null, 2) + '\n');
}
console.log(`Fixture export written to ${outDir}:`);
for (const name of Object.keys(files)) {
  const rows = files[name];
  console.log(`  ${name}: ${Array.isArray(rows) ? rows.length : 1} record(s)`);
}
