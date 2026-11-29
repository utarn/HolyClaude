import { readFileSync, writeFileSync } from 'node:fs';

// antigravity-claude-proxy 3.2.0 binds the dashboard's Add Account button as
// `@click="addAccountWeb"`. Alpine passes the click event as the first
// argument, so the OAuth request becomes:
//   /api/auth/url?email=%5Bobject%20PointerEvent%5D
// The email is unused today, but the query is wrong and would break if the
// server starts honoring it. Call the method instead.
const DEFAULT_INDEX_FILE =
  '/usr/local/lib/node_modules/antigravity-claude-proxy/public/index.html';
const BROKEN_BINDING = '@click="addAccountWeb"';
const FIXED_BINDING = '@click="addAccountWeb()"';

const indexFile = process.argv[2] || DEFAULT_INDEX_FILE;

function fail(message) {
  console.error(`[patch] ERROR: ${message}`);
  process.exit(1);
}

function countOccurrences(source, search) {
  return source.split(search).length - 1;
}

let source;
try {
  source = readFileSync(indexFile, 'utf8');
} catch (error) {
  fail(`cannot read ${indexFile}: ${error.message}`);
}

const brokenCount = countOccurrences(source, BROKEN_BINDING);
const fixedCount = countOccurrences(source, FIXED_BINDING);

if (fixedCount === 1 && brokenCount === 0) {
  process.stdout.write(`[patch] Add Account binding already fixed in ${indexFile}\n`);
  process.exit(0);
}

if (brokenCount !== 1) {
  fail(
    `expected exactly one ${BROKEN_BINDING} in ${indexFile}, found ${brokenCount}`,
  );
}

const patched = source.replace(BROKEN_BINDING, FIXED_BINDING);
if (
  countOccurrences(patched, FIXED_BINDING) !== 1 ||
  countOccurrences(patched, BROKEN_BINDING) !== 0
) {
  fail(`replacement produced an unexpected binding count in ${indexFile}`);
}

try {
  writeFileSync(indexFile, patched);
} catch (error) {
  fail(`cannot write ${indexFile}: ${error.message}`);
}

process.stdout.write(`[patch] Fixed Add Account binding in ${indexFile}\n`);
