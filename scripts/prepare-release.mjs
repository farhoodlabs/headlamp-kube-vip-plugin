#!/usr/bin/env node
/**
 * Updates artifacthub-pkg.yml and CHANGELOG.md for the version in package.json.
 *
 *   node scripts/prepare-release.mjs <tarball>
 *
 * The "Unreleased" section of CHANGELOG.md becomes the release's section and its list of
 * changes on ArtifactHub, so a release cannot repeat the previous one's changelog.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { parseDocument } from 'yaml';

const KINDS = ['added', 'changed', 'deprecated', 'removed', 'fixed', 'security'];

const [tarball] = process.argv.slice(2);
if (!tarball) throw new Error('Usage: prepare-release.mjs <tarball>');

const { version, repository } = JSON.parse(readFileSync('package.json', 'utf8'));
const repositoryUrl = repository.url.replace(/^git\+/, '').replace(/\.git$/, '');
const now = new Date();

// --- CHANGELOG.md ---------------------------------------------------------------
const changelog = readFileSync('CHANGELOG.md', 'utf8');
const unreleased = /^## Unreleased\n([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(changelog);
const changes = [];
let kind;
for (const line of unreleased?.[1].split('\n') ?? []) {
  const heading = /^### (\w+)$/.exec(line);
  if (heading) kind = heading[1].toLowerCase();
  else if (line.startsWith('- ')) changes.push({ kind, description: line.slice(2).trim() });
  else if (/^ {2}\S/.test(line)) changes.at(-1).description += ` ${line.trim()}`;
}
if (changes.length === 0) throw new Error('CHANGELOG.md has no changes under "## Unreleased"');
const unknown = changes.find(change => !KINDS.includes(change.kind));
if (unknown) throw new Error(`Put this under one of ${KINDS.join(', ')}: ${unknown.description}`);

const heading = `## ${version} — ${now.toISOString().slice(0, 10)}`;
writeFileSync('CHANGELOG.md', changelog.replace(/^## Unreleased$/m, `## Unreleased\n\n${heading}`));

// --- artifacthub-pkg.yml ----------------------------------------------------------
const pkg = parseDocument(readFileSync('artifacthub-pkg.yml', 'utf8'));
const checksum = createHash('sha256').update(readFileSync(tarball)).digest('hex');
pkg.set('version', version);
pkg.set('createdAt', now.toISOString().replace(/\.\d+Z$/, 'Z'));
pkg.set('changes', pkg.createNode(changes));
pkg.setIn(
  ['annotations', 'headlamp/plugin/archive-url'],
  `${repositoryUrl}/releases/download/v${version}/${basename(tarball)}`
);
pkg.setIn(['annotations', 'headlamp/plugin/archive-checksum'], `sha256:${checksum}`);
writeFileSync('artifacthub-pkg.yml', pkg.toString({ lineWidth: 0 }));

console.log(`Prepared v${version} with ${changes.length} changes`);
