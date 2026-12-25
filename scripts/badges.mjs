/**
 * badges.mjs
 * Version: 1.0.2
 *
 * Updates the shields.io endpoint badge (npm-<package name>.json) stored in a GitHub gist with the
 * all-time npm downloads of the package in ../package.json, formatted with one decimal (e.g. 1.1M).
 *
 * Usage:
 *   node scripts/badges.mjs --version, -v  Show the script version
 *   node scripts/badges.mjs --help, -h     Show the help
 *   node scripts/badges.mjs [--dry-run|-n]
 *
 * Env:
 *   GIST_ID      Id of the gist holding npm-<package name>.json (required)
 *   GIST_TOKEN   Classic personal access token with the `gist` scope (optional, default the GitHub CLI token from `gh auth token`)
 *
 * Requirements:
 *   Node.js 18+ (for global fetch)
 *
 * To switch on the daily badge in a repository (the `Update badges` workflow, .github/workflows/badges.yml, runs this script):
 *   1. Create a public gist with a file named npm-<package name>.json (scope joined by a dash: @scope/name gives npm-scope-name.json),
 *      with any valid content such as {}, e.g. `gh gist create --public npm-<package name>.json`. Several repositories can share one gist,
 *      since every package writes its own file.
 *   2. Set the repository variable GIST_ID to the id of the gist (the last part of its url):
 *      `gh variable set GIST_ID --repo <owner>/<repo> --body <gist id>`.
 *   3. Add the repository secret GIST_TOKEN, a classic personal access token with only the `gist` scope:
 *      `gh secret set GIST_TOKEN --repo <owner>/<repo>`. A secret cannot be read back, so it cannot be copied between repositories.
 *   4. Push the workflow and this script to the default branch, then run `Update badges` once from the Actions tab (a workflow can be
 *      dispatched only when its file is on the default branch) and check that the gist file holds the real total.
 *   5. In README.md and CHANGELOG.md replace the npm downloads badge with the gist endpoint badge (the badge shows the old value until
 *      shields.io and the GitHub image proxy refresh their cache, about 5 minutes):
 *      [![npm downloads](https://img.shields.io/endpoint?url=https://gist.githubusercontent.com/<owner>/<gist id>/raw/npm-<package name>.json)](https://www.npmjs.com/package/<package name>)
 *   A package that is never published (private, or without the publish workflow) has no downloads: do not add the workflow there.
 *
 * To test locally: GIST_ID=<gist id> node scripts/badges.mjs --dry-run (add GIST_TOKEN or log in with `gh auth login` to write the gist).
 *
 * The script runs only when executed directly. Importing it exposes `main` without side effects.
 */

/* oxlint-disable no-console */
/* oxlint-disable typescript/no-unsafe-type-assertion */

import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptVersion = '1.0.2';

/**
 * Get the name of the gist file holding the endpoint badge of a package: `npm-<package name>.json`,
 * with the scope of a scoped package joined by a dash (`@scope/name` gives `npm-scope-name.json`).
 *
 * @param {string} pkgName - NPM package name.
 * @returns {string} The gist file name.
 */
export function badgeFileName(pkgName) {
  return `npm-${pkgName.replace(/^@/, '').replaceAll('/', '-')}.json`;
}

/** The npm downloads API answers for at most 18 months per request, so the total is summed over chunks of this many days. */
const chunkDays = 540;

/**
 * @typedef {{ schemaVersion: 1, label: string, message: string, color: string }} EndpointBadge
 */

/**
 * Builds the help text.
 *
 * @returns {string} The usage message.
 */
function usage() {
  return [
    'Usage: node scripts/badges.mjs [--dry-run|-n]',
    '',
    'Update the npm-<package name>.json shields.io endpoint badge of the package in ../package.json in the gist GIST_ID,',
    'authenticating with GIST_TOKEN or, when not set, the GitHub CLI token.',
    '',
    '  --dry-run, -n  Print the badge without updating the gist',
    '  --version, -v  Show the script version',
    '  --help, -h     Show this help message',
  ].join('\n');
}

/**
 * Sleep for a given amount of time.
 *
 * @param {number} ms - Duration in milliseconds.
 * @returns {Promise<void>} Resolves after `ms`.
 */
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Fetch a JSON document, retrying with backoff on HTTP 429 (the npm downloads API rate-limits bursts).
 *
 * @param {string} url - Url to fetch.
 * @returns {Promise<unknown>} Parsed JSON.
 */
async function fetchJson(url) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const res = await fetch(url, { headers: { 'accept': 'application/json', 'user-agent': 'npm-badges' } });
    if (res.ok) return await res.json();
    if (res.status !== 429) {
      const text = await res.text().catch(() => '');
      throw new Error(`HTTP ${res.status} fetching ${url}\n${text.slice(0, 200)}`);
    }
    await sleep(2000 * 2 ** attempt);
  }
  throw new Error(`HTTP 429 fetching ${url}`);
}

/**
 * Format a date as YYYY-MM-DD (UTC).
 *
 * @param {Date} date - Date to format.
 * @returns {string} The day key.
 */
function dayKey(date) {
  return date.toISOString().slice(0, 10);
}

/**
 * Sum the all-time npm downloads of a package, from its creation date to today, in chunks of at most 18 months.
 *
 * @param {string} pkgName - NPM package name.
 * @returns {Promise<number>} Total downloads.
 */
async function fetchTotalDownloads(pkgName) {
  const encoded = encodeURIComponent(pkgName).replace('%40', '@');
  const doc = /** @type {{ time?: { created?: string } }} */ (await fetchJson(`https://registry.npmjs.org/${encoded}`));
  const day = 86_400_000;
  let start = new Date((doc.time?.created ?? '2015-01-10').slice(0, 10));
  const end = new Date(dayKey(new Date()));
  let total = 0;
  while (start <= end) {
    const stop = new Date(Math.min(start.getTime() + (chunkDays - 1) * day, end.getTime()));
    const data = /** @type {{ downloads?: number }} */ (await fetchJson(`https://api.npmjs.org/downloads/point/${dayKey(start)}:${dayKey(stop)}/${encoded}`));
    total += data.downloads ?? 0;
    start = new Date(stop.getTime() + day);
  }
  return total;
}

/**
 * Format a count with a metric suffix and always one decimal (e.g. 950, 1.0k, 693.6k, 1.1M, 12.2M).
 *
 * @param {number} n - Count to format.
 * @returns {string} The formatted count.
 */
export function formatCount(n) {
  const units = ['', 'k', 'M', 'B'];
  let value = n;
  let unit = 0;
  // Round before choosing the unit so 999,960 becomes 1.0M instead of 1000.0k.
  while (unit < units.length - 1 && Math.round(value * 10) / 10 >= 1000) {
    value /= 1000;
    unit++;
  }
  return unit === 0 ? String(n) : `${value.toFixed(1)}${units[unit]}`;
}

/**
 * Build a shields.io endpoint badge.
 *
 * @param {string} label - Badge label.
 * @param {number} count - Badge count.
 * @returns {EndpointBadge} The badge JSON.
 */
function badge(label, count) {
  return { schemaVersion: 1, label, message: formatCount(count), color: 'blue' };
}

/**
 * Update the badge files, retrying HTTP 409 conflicts when repositories write to the same gist concurrently.
 *
 * @param {string} gistId - Gist id.
 * @param {string} token - Token with the `gist` scope.
 * @param {Record<string, EndpointBadge>} files - Files to write, by filename.
 * @returns {Promise<void>}
 * @throws {Error} If the update fails after five attempts or returns a different HTTP error.
 */
async function updateGist(gistId, token, files) {
  const body = { files: Object.fromEntries(Object.entries(files).map(([filename, json]) => [filename, { content: JSON.stringify(json) + '\n' }])) };
  const url = `https://api.github.com/gists/${encodeURIComponent(gistId)}`;
  const options = {
    method: 'PATCH',
    headers: {
      'accept': 'application/vnd.github+json',
      'authorization': `Bearer ${token}`,
      'content-type': 'application/json',
      'user-agent': 'npm-badges',
      'x-github-api-version': '2022-11-28',
    },
    body: JSON.stringify(body),
  };
  const maxAttempts = 5;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const res = await fetch(url, options);
    if (res.ok) return;

    const text = await res.text().catch(() => '');
    if (res.status !== 409 || attempt === maxAttempts) {
      throw new Error(`HTTP ${res.status} updating gist ${gistId}\n${text.slice(0, 200)}`);
    }

    // Add jitter so competing repositories do not retry in lockstep.
    const delay = Math.round(1000 * 2 ** (attempt - 1) * (1 + Math.random()));
    console.warn(`HTTP 409 updating gist ${gistId}, retrying in ${delay}ms (attempt ${attempt + 1}/${maxAttempts})`);
    await sleep(delay);
  }
}

/**
 * Get the token of the GitHub CLI, used when GIST_TOKEN is not set (e.g. when run locally).
 *
 * @returns {string | undefined} The token, or undefined when gh is not installed or not logged in.
 */
function ghAuthToken() {
  try {
    return execFileSync('gh', ['auth', 'token'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || undefined;
  } catch {
    return undefined;
  }
}

/**
 * Compute the badge and update the gist.
 *
 * @param {string} pkgPath - Path of the package.json.
 * @param {boolean} dryRun - When true, print the badge without updating the gist.
 * @returns {Promise<void>}
 */
async function updateBadges(pkgPath, dryRun) {
  const pkg = /** @type {{ name?: unknown }} */ (JSON.parse(await readFile(pkgPath, 'utf8')));
  if (typeof pkg.name !== 'string' || !pkg.name) throw new Error(`Missing/invalid "name" in ${pkgPath}`);

  const gistId = process.env.GIST_ID;
  if (!gistId) throw new Error('Set GIST_ID to the id of the gist holding the badge');
  const token = process.env.GIST_TOKEN || (dryRun ? undefined : ghAuthToken());
  if (!dryRun && !token) throw new Error('Set GIST_TOKEN or log in with the GitHub CLI (gh auth login), or use --dry-run');

  const downloads = await fetchTotalDownloads(pkg.name);
  const badgeFile = badgeFileName(pkg.name);
  const files = { [badgeFile]: badge('downloads', downloads) };

  console.log(`npm ${pkg.name}: ${downloads} downloads -> ${files[badgeFile].message} (${badgeFile})`);

  if (dryRun || !token) {
    console.log('[dry-run] Gist not updated');
    return;
  }
  await updateGist(gistId, token, files);
  console.log(`Gist ${gistId} updated`);
}

/**
 * Entrypoint.
 *
 * @param {string[]} [args] - Command line arguments, without the runtime and script paths.
 * @param {string} [pkgPath] - Path of the package.json.
 * @returns {Promise<number>} The exit code.
 */
export async function main(args = process.argv.slice(2), pkgPath = fileURLToPath(new URL('../package.json', import.meta.url))) {
  if (args.includes('--version') || args.includes('-v')) {
    console.log(scriptVersion);
    return 0;
  }

  if (args.includes('--help') || args.includes('-h')) {
    console.log(usage());
    return 0;
  }

  try {
    await updateBadges(pkgPath, args.includes('--dry-run') || args.includes('-n'));
    return 0;
  } catch (err) {
    console.error(err instanceof Error ? err.stack : String(err));
    return 1;
  }
}

// `import.meta.main` needs Node.js 22.18 or 24.2; older runtimes fall back to comparing the executed script path.
if (import.meta.main ?? path.resolve(process.argv[1] ?? '') === import.meta.filename) process.exitCode = await main();
