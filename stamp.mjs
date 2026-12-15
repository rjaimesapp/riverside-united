// Run before publishing: node stamp.mjs
// Browsers keep files for 10 minutes, so after an update they could mix old and new ones and show a blank page.
// This puts a version made from the files' contents on every link between them, so they always load as a matching set.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('.', import.meta.url));
const read = f => readFileSync(dir + f, 'utf8');
const LINK = /((?:app|stats|lock|sign)\.js|style\.css)(?:\?v=\w+)?(?=['"])/g;

const parts = ['app.js', 'stats.js', 'lock.js', 'sign.js', 'style.css'].map(f => read(f).replace(LINK, '$1'));
const version = createHash('sha256').update(parts.join('\0')).digest('hex').slice(0, 8);

// The files whose links are out of date, with the text they should have.
export const outdated = ['app.js', ...readdirSync(dir).filter(f => f.endsWith('.html'))]
  .map(f => [f, read(f).replace(LINK, `$1?v=${version}`)])
  .filter(([f, text]) => text !== read(f));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const [f, text] of outdated) writeFileSync(dir + f, text);
  console.log(`version ${version}, updated ${outdated.length} files`);
}
