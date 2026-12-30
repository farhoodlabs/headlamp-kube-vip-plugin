// Check the actual archive before publication, including everything copied by the SDK.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { basename } from 'node:path';

const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
const path = `kube-vip-${pkg.version}.tar.gz`;
const files = execFileSync('tar', ['-tzf', path], { encoding: 'utf8' })
  .trim()
  .split('\n')
  .filter(file => !file.endsWith('/'));
const expected = [
  'LICENSE',
  'README.md',
  'main.js',
  'package.json',
  ...pkg.headlamp.i18n.map(locale => `locales/${locale}/translation.json`),
];
const missing = new Set(expected);
// The Headlamp CLI uses the checkout directory as the archive root.
const prefix = basename(process.cwd()) + '/';

for (const file of files) {
  if (!file.startsWith(prefix)) throw Error('Unexpected package root');
  const name = file.slice(prefix.length);
  if (!missing.delete(name)) throw Error('Unexpected or duplicate archive entry');
  const content = execFileSync('tar', ['-xOzf', path, '--', file]);
  if (!content.equals(readFileSync(name === 'main.js' ? 'dist/main.js' : name))) {
    throw Error(`Packaged ${name} differs from the checked source`);
  }
}
if (missing.size) throw Error(`Missing archive entries: ${[...missing].join(', ')}`);

// Catch common accidental pastes in demo data. Images and attachments still need
// a visual check before they are included in any issue, PR or catalog description.
const privateAddress =
  /\b(?:10\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])|192\.168)\.\d{1,3}\.\d{1,3}\b|\bf[cd][0-9a-f]{2}:/i;
for (const file of ['README.md', 'artifacthub-pkg.yml', 'CHANGELOG.md', 'src/test/fixtures.ts']) {
  const text = readFileSync(file, 'utf8');
  if (
    privateAddress.test(text) ||
    /-----BEGIN [A-Z ]*PRIVATE KEY-----|Bearer\s+[\w.-]{16,}/i.test(text)
  ) {
    throw Error(`Check ${file} for private example data before publishing`);
  }
}
console.log('Verified package contents, translations and public example data');
