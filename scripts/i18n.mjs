// Use the TypeScript parser already in the build to extract literal t() and msg() keys.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import ts from 'typescript';

const read = path => JSON.parse(readFileSync(path, 'utf8'));
const check = process.argv.includes('--check');
const keys = new Set();
const tokens = text => (text.match(/{{\w+}}/g) ?? []).sort().join(' ');

for (const path of ts.sys.readDirectory('src', ['.ts', '.tsx'], ['**/*.test.*', 'test/**'])) {
  const file = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest);
  function visit(node) {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      ['t', 'msg'].includes(node.expression.text) &&
      node.arguments.length &&
      ts.isStringLiteralLike(node.arguments[0])
    ) {
      keys.add(node.arguments[0].text);
    }
    ts.forEachChild(node, visit);
  }
  visit(file);
}

for (const locale of read('package.json').headlamp.i18n) {
  const dir = `locales/${locale}`;
  const path = `${dir}/translation.json`;
  const existing = existsSync(path) ? read(path) : {};
  const catalog = {};
  for (const key of [...keys].sort()) {
    const value = existing[key] ?? '';
    if (check && (!value.trim() || tokens(value) !== tokens(key))) {
      throw Error(`${path} needs a translation with matching placeholders for "${key}"`);
    }
    catalog[key] = value;
  }
  if (check) {
    if (JSON.stringify(existing) !== JSON.stringify(catalog)) throw Error('Run pnpm run i18n');
  } else {
    mkdirSync(dir, { recursive: true });
    writeFileSync(path, JSON.stringify(catalog, null, 2) + '\n');
  }
  console.log(`${path} contains ${keys.size} messages`);
}
