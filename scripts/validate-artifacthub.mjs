#!/usr/bin/env node
/**
 * Validates artifacthub-pkg.yml against package.json, so a release cannot publish
 * metadata that points at a different version than the one being released.
 */
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

const errors = [];
const pkg = parse(read('artifacthub-pkg.yml')) ?? {};
const npm = JSON.parse(read('package.json'));

for (const field of ['version', 'name', 'displayName', 'description', 'homeURL', 'createdAt']) {
  if (!pkg[field]) errors.push(`Missing required field: ${field}`);
}

const version = String(pkg.version ?? '');
if (!/^\d+\.\d+\.\d+$/.test(version)) {
  errors.push(`version '${version}' is not SemVer (expected X.Y.Z)`);
}
if (version !== npm.version) {
  errors.push(`version '${version}' does not match package.json ('${npm.version}')`);
}
if (Number.isNaN(Date.parse(pkg.createdAt))) {
  errors.push(`createdAt '${pkg.createdAt}' is not a valid date`);
}

const annotations = pkg.annotations ?? {};
const minimum = '0.41';
if (
  annotations['headlamp/plugin/version-compat'] !== `>=${minimum}` ||
  !pkg.install?.includes(` ${minimum} or later`) ||
  !read('README.md').includes(`Headlamp ${minimum} or later`)
) {
  errors.push(
    'Keep the minimum Headlamp version aligned in the README, install instructions and compatibility annotation'
  );
}
const archiveUrl = String(annotations['headlamp/plugin/archive-url'] ?? '');
const checksum = String(annotations['headlamp/plugin/archive-checksum'] ?? '');
if (!archiveUrl.includes(`/releases/download/v${version}/`)) {
  errors.push(`archive-url does not point at the v${version} release: '${archiveUrl}'`);
}
if (!/^sha256:[0-9a-f]{64}$/.test(checksum)) {
  errors.push(`archive-checksum '${checksum}' is not sha256:<64 hex characters>`);
}
if (!Array.isArray(pkg.changes) || pkg.changes.length === 0) {
  errors.push('changes must list what this version changed');
}

if (errors.length > 0) {
  for (const error of errors) console.error(`::error file=artifacthub-pkg.yml::${error}`);
  process.exit(1);
}
console.log(`artifacthub-pkg.yml valid: ${pkg.name} ${version}`);
