// Purpose: Write docs/openapi.json from the code, or check that the committed copy is up to date.
// Usage: npm run openapi        (write)
//        npm run openapi:check  (exit 1 if docs/openapi.json is stale; tests/openapi.test.js does the same)

import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { buildOpenApiDocument } from '../src/openapi/document.js';

export const OPENAPI_FILE = fileURLToPath(new URL('../../docs/openapi.json', import.meta.url));

/**
 * Render the document exactly as it is committed: two-space JSON and a final newline.
 *
 * @returns {string} File contents.
 */
export function renderOpenApiFile() {
  return `${JSON.stringify(buildOpenApiDocument(), null, 2)}\n`;
}

async function main() {
  const expected = renderOpenApiFile();

  if (process.argv.includes('--check')) {
    const current = await readFile(OPENAPI_FILE, 'utf8').catch(() => '');
    if (current !== expected) {
      console.error(
        'docs/openapi.json is out of date. Run "npm run openapi" and commit the result.',
      );
      process.exitCode = 1;
      return;
    }
    console.log('docs/openapi.json is up to date.');
    return;
  }

  await writeFile(OPENAPI_FILE, expected);
  console.log('Wrote docs/openapi.json.');
}

// Why: Only run when called as a script, so tests can import renderOpenApiFile() without writing.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main();
}
