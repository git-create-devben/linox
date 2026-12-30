/**
 * Bundles src/mcp-card into one HTML page and writes it to src/lib/mcp/card.generated.ts, where the
 * MCP server reads it. Runs before dev, build, lint and test. Any problem stops it with an error.
 */
import { randomUUID } from 'node:crypto';
import { existsSync, realpathSync } from 'node:fs';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUTPUT = path.join(ROOT, 'src/lib/mcp/card.generated.ts');
const ENTRY = `import '@/mcp-card/main';`;
/** `cardHtml` in card-resource.ts puts the address of the site here. */
const SITE_PLACE = '"__LINOX_SITE__"';

/** All that may be in the page. Every app can read it, so code of the server stays out. */
const ALLOWED_FILES = [
  'src/mcp-card/',
  'src/components/mcp/',
  'src/styles/mcp-views.css',
  'src/lib/email/order-email-templates.ts',
  'src/lib/lagos-time.ts',
  'src/lib/mcp/approval-answer.ts',
  'src/lib/mcp/view-data.ts',
  'src/lib/money.ts',
  'src/lib/photo-crop.ts',
  'src/types/orders.ts',
];
const ALLOWED_PACKAGES = [
  '@modelcontextprotocol/client',
  '@modelcontextprotocol/core',
  '@modelcontextprotocol/ext-apps',
  'react',
  'react-dom',
  'scheduler',
  'zod',
];
const ENTRY_NAME = 'card-entry.tsx';
/** React looks for `process.emit`, which browsers lack. Any other use would read settings. */
const PROCESS = /\bprocess\b(?!\.emit\b|=="object")/;

/** @param {string} file */
function isAllowed(file) {
  if (file === ENTRY_NAME) return true;
  const [, name] = /.*node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(file) ?? [];
  return name === undefined
    ? ALLOWED_FILES.some((known) => (known.endsWith('/') ? file.startsWith(known) : file === known))
    : ALLOWED_PACKAGES.includes(name);
}

/**
 * Bundle some code, the card's own by default, into one HTML page.
 * @param {string} [source]
 * @returns {Promise<string>}
 */
export async function buildCard(source = ENTRY) {
  const { outputFiles, metafile, warnings } = await build({
    stdin: { contents: source, resolveDir: ROOT, sourcefile: ENTRY_NAME, loader: 'tsx' },
    absWorkingDir: ROOT,
    tsconfig: path.join(ROOT, 'tsconfig.json'),
    outdir: 'card',
    bundle: true,
    write: false,
    metafile: true,
    minify: true,
    platform: 'browser',
    format: 'iife',
    target: 'es2022',
    jsx: 'automatic',
    legalComments: 'none',
    sourcemap: false,
    define: { 'process.env.NODE_ENV': '"production"' },
    logLevel: 'silent',
  });
  // Files that were read but left nothing in the page do not count.
  const used = Object.values(metafile.outputs).flatMap(({ inputs }) =>
    Object.keys(inputs).filter((file) => inputs[file].bytesInOutput > 0)
  );
  const wrong = used.filter((file) => !isAllowed(file));
  if (wrong.length > 0) throw new Error(`The card may not hold ${wrong.join(', ')}`);
  if (warnings.length > 0) {
    throw new Error(`The card has warnings: ${warnings.map(({ text }) => text).join('; ')}`);
  }

  const read = (ending) => outputFiles.find((file) => file.path.endsWith(ending))?.text.trim() ?? '';
  const code = read('.js');
  if (PROCESS.test(code)) throw new Error('The card may not read process.env');

  // Written so that they mean the same in code but do not end the element they stand in.
  const script = code.replace(/<\/(?=script)/gi, '<\\/').replaceAll('<!--', '\\x3c!--');
  const style = read('.css').replace(/<\/(?=style)/gi, '<\\/').replaceAll('<!--', '\\3c !--');
  if (script.includes(SITE_PLACE)) throw new Error('The card may not hold the place of the address');

  return [
    '<!doctype html><html lang="en"><head><meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    '<meta name="format-detection" content="telephone=no, date=no, address=no, email=no">',
    `<title>LINØX store</title><style>${style}</style></head><body><div id="root"></div>`,
    `<script type="application/json" id="linox-site">${SITE_PLACE}</script>`,
    `<script>${script}</script></body></html>`,
  ].join('\n');
}

/** @returns {Promise<string>} */
async function writeCard() {
  const html = await buildCard();
  const content = `// Made by scripts/build-mcp-card.mjs. Do not edit.\nexport const CARD_PAGE: string =\n  ${JSON.stringify(html)};\n`;
  if ((await readFile(OUTPUT, 'utf8').catch(() => '')) === content) return html;
  // Lint and test may run at the same time, and neither may see half a file.
  const draft = `${OUTPUT}.${randomUUID()}.tmp`;
  try {
    await writeFile(draft, content);
    await rename(draft, OUTPUT);
  } finally {
    await rm(draft, { force: true });
  }
  return html;
}

// Node gives the path as it was typed, which may lead through a link.
const [, started] = process.argv;
if (
  started &&
  existsSync(started) &&
  realpathSync(started) === realpathSync(fileURLToPath(import.meta.url))
) {
  const html = await writeCard();
  console.log(`The card is ready: ${Math.ceil(Buffer.byteLength(html) / 1024)} KB.`);
}
