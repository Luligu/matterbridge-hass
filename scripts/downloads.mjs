/**
 * downloads.mjs
 * Version: 2.3.0
 *
 * Prints daily npm downloads for the last 30 days and today for the package in ../package.json,
 * followed by the total downloads of the last 18 months and the all time total since the package creation
 * (summed over consecutive 18 months windows, the longest range npm accepts in a single query).
 * It queries explicit date ranges because the npm `last-week` / `last-month` periods can return stale data.
 *
 * Usage:
 *   node scripts/downloads.mjs --version, -v  Show the script version
 *   node scripts/downloads.mjs --help, -h     Show the help
 *   node scripts/downloads.mjs [--dry-run|-n]
 *
 * Requirements:
 *   Node.js 18+ (for global fetch)
 *
 * The script runs only when executed directly. Importing it exposes `main` without side effects.
 */

/* oxlint-disable no-console */
/* oxlint-disable typescript/no-unnecessary-type-conversion */
/* oxlint-disable typescript/no-unsafe-type-assertion */

import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptVersion = '2.3.0';

/** Number of days before today to include in the daily range. */
const rangeDays = 30;

/** Number of months before today to include in the long period total (npm limits a query to 18 months). */
const totalMonths = 18;

/** First day for which npm has download data. */
const npmFirstDay = '2015-01-10';

/** Maximum number of trailing zero days treated as not yet published by npm. */
const maxPendingDays = 2;

/**
 * @typedef {{ day: string, downloads: number }} DownloadRow
 */

/**
 * @typedef {{ start: string, end: string, package: string, downloads: DownloadRow[] }} NpmDownloadsRangeResponse
 */

/**
 * @typedef {{ start: string, end: string, package: string, downloads: number }} NpmDownloadsPointResponse
 */

/**
 * @typedef {{ total: number, avg: number, min: DownloadRow, max: DownloadRow }} DownloadSummary
 */

/**
 * Builds the help text.
 *
 * @returns {string} The usage message.
 */
function usage() {
  return [
    'Usage: node scripts/downloads.mjs [--dry-run|-n]',
    '',
    `Print the daily npm downloads of the last ${rangeDays} days and today, the total of the last ${totalMonths} months and the all time total for the package in ../package.json.`,
    '',
    '  --dry-run, -n  Print the package name without querying the npm registry',
    '  --version, -v  Show the script version',
    '  --help, -h     Show this help message',
  ].join('\n');
}

/**
 * Read the package name from a package.json file.
 *
 * @param {string} pkgPath - Path of the package.json.
 * @returns {Promise<string>} The package name.
 */
async function readPackageName(pkgPath) {
  const pkg = /** @type {unknown} */ (JSON.parse(await readFile(pkgPath, 'utf8')));
  if (!pkg || typeof pkg !== 'object') {
    throw new Error(`Unexpected JSON in ${pkgPath}`);
  }
  const name = /** @type {Record<string, unknown>} */ (pkg).name;
  if (typeof name !== 'string' || !name) {
    throw new Error(`Missing/invalid "name" in ${pkgPath}`);
  }
  return name;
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
 * Return the date a number of days before the given date.
 *
 * @param {Date} date - Reference date.
 * @param {number} days - Number of days to go back.
 * @returns {Date} The earlier date.
 */
function daysBefore(date, days) {
  return new Date(date.getTime() - days * 24 * 60 * 60 * 1000);
}

/**
 * Return the same UTC day a number of months after (positive) or before (negative) the given date, clamped to the last day of the target month.
 *
 * @param {Date} date - Reference date.
 * @param {number} months - Number of months to add.
 * @returns {Date} The shifted date.
 */
function addMonths(date, months) {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + months;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(date.getUTCDate(), lastDay)));
}

/**
 * Fetch a JSON document from the npm downloads API.
 *
 * @param {string} url - API URL.
 * @returns {Promise<unknown>} Parsed JSON, or null when npm has no download data for the package.
 */
async function fetchNpm(url) {
  const res = await fetch(url, { headers: { accept: 'application/json' } });

  // npm answers 404 until it publishes the first daily count of a new package.
  if (res.status === 404) return null;

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`HTTP ${res.status} fetching ${url}\n${text}`);
  }
  return /** @type {unknown} */ (await res.json());
}

/**
 * Fetch npm daily download stats for an explicit date range.
 *
 * @param {string} pkgName - NPM package name.
 * @param {string} start - First day (YYYY-MM-DD).
 * @param {string} end - Last day (YYYY-MM-DD).
 * @returns {Promise<NpmDownloadsRangeResponse | null>} Range response, or null when npm has no download data for the package.
 */
async function fetchRangeDownloads(pkgName, start, end) {
  const url = `https://api.npmjs.org/downloads/range/${start}:${end}/${encodeURIComponent(pkgName)}`;
  const data = /** @type {NpmDownloadsRangeResponse | null} */ (await fetchNpm(url));
  if (data !== null && !Array.isArray(data?.downloads)) {
    throw new Error(`Unexpected response shape from ${url}`);
  }
  return data;
}

/**
 * Fetch the npm total downloads for an explicit date range.
 *
 * @param {string} pkgName - NPM package name.
 * @param {string} start - First day (YYYY-MM-DD).
 * @param {string} end - Last day (YYYY-MM-DD).
 * @returns {Promise<NpmDownloadsPointResponse | null>} Point response, or null when npm has no download data for the package.
 */
async function fetchPointDownloads(pkgName, start, end) {
  const url = `https://api.npmjs.org/downloads/point/${start}:${end}/${encodeURIComponent(pkgName)}`;
  const data = /** @type {NpmDownloadsPointResponse | null} */ (await fetchNpm(url));
  if (data !== null && typeof data?.downloads !== 'number') {
    throw new Error(`Unexpected response shape from ${url}`);
  }
  return data;
}

/**
 * Fetch the creation day of the package from the npm registry.
 *
 * @param {string} pkgName - NPM package name.
 * @returns {Promise<string | null>} The creation day (YYYY-MM-DD), or null when the package is not on the registry.
 */
async function fetchCreatedDay(pkgName) {
  const url = `https://registry.npmjs.org/${pkgName.replace('/', '%2F')}`;
  const data = /** @type {{ time?: { created?: unknown } } | null} */ (await fetchNpm(url));
  const created = data?.time?.created;
  if (data === null) return null;
  if (typeof created !== 'string') {
    throw new Error(`Missing creation time in ${url}`);
  }
  return created.slice(0, 10);
}

/**
 * Fetch the npm total downloads from the package creation to today, summing consecutive windows of `totalMonths` months.
 *
 * @param {string} pkgName - NPM package name.
 * @param {Date} today - Last day of the range.
 * @returns {Promise<{ start: string, end: string, downloads: number } | null>} The all time total, or null when npm has no data for the package.
 */
async function fetchAllTimeDownloads(pkgName, today) {
  const created = await fetchCreatedDay(pkgName);
  if (!created) return null;
  const start = created < npmFirstDay ? npmFirstDay : created;
  const end = dayKey(today);

  /** @type {Promise<NpmDownloadsPointResponse | null>[]} */
  const windows = [];
  for (let from = new Date(`${start}T00:00:00Z`); dayKey(from) <= end; ) {
    const to = daysBefore(addMonths(from, totalMonths), 1);
    windows.push(fetchPointDownloads(pkgName, dayKey(from), dayKey(to) < end ? dayKey(to) : end));
    from = daysBefore(to, -1);
  }

  let downloads = 0;
  for (const w of await Promise.all(windows)) downloads += w?.downloads ?? 0;
  return { start, end, downloads };
}

/**
 * Find the trailing zero days that npm has not published yet.
 *
 * @param {DownloadRow[]} rows - Daily rows sorted by day.
 * @returns {Set<string>} The pending days.
 */
function findPendingDays(rows) {
  const pendingDays = new Set();
  for (let i = rows.length - 1; i >= 0 && pendingDays.size < maxPendingDays && rows[i].downloads === 0; i -= 1) {
    pendingDays.add(rows[i].day);
  }
  return pendingDays;
}

/**
 * Compute the total, average, minimum and maximum of a set of daily rows.
 *
 * @param {DownloadRow[]} rows - Daily rows.
 * @returns {DownloadSummary} The summary.
 */
function summarize(rows) {
  let total = 0;
  let min = rows[0] ?? { day: '-', downloads: 0 };
  let max = min;
  for (const r of rows) {
    total += r.downloads;
    if (r.downloads < min.downloads) min = r;
    if (r.downloads > max.downloads) max = r;
  }
  return { total, avg: Math.round(total / (rows.length || 1)), min, max };
}

/**
 * Pad a string on the left.
 *
 * @param {string} s - Input.
 * @param {number} width - Target width.
 * @returns {string} Left-padded string.
 */
function padLeft(s, width) {
  return s.padStart(width);
}

/**
 * Pad a string on the right.
 *
 * @param {string} s - Input.
 * @param {number} width - Target width.
 * @returns {string} Right-padded string.
 */
function padRight(s, width) {
  return s.padEnd(width);
}

/**
 * Format a number with locale separators.
 *
 * @param {number} n - Number to format.
 * @returns {string} Formatted number.
 */
function formatNumber(n) {
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 }).format(n || 0);
}

/**
 * Minimal ANSI styling with auto-disable in non-TTY or when NO_COLOR is set.
 */
const colorEnabled = Boolean(process.stdout.isTTY && !process.env.NO_COLOR && process.env.TERM !== 'dumb' && process.env.FORCE_COLOR !== '0');

/**
 * Build a function that wraps a string with an ANSI SGR code.
 *
 * @param {string} code - SGR code.
 * @returns {(text: string) => string} The styling function.
 */
function ansi(code) {
  return (text) => (colorEnabled ? `\u001b[${code}m${text}\u001b[0m` : text);
}

const style = {
  bold: ansi('1'),
  dim: ansi('2'),
  cyan: ansi('36'),
  green: ansi('32'),
  yellow: ansi('33'),
};

/**
 * Print the downloads of the package.
 *
 * @param {string} pkgPath - Path of the package.json.
 * @param {boolean} dryRun - When true, print the package name without querying the npm registry.
 * @returns {Promise<void>}
 */
async function printDownloads(pkgPath, dryRun) {
  const name = await readPackageName(pkgPath);

  if (dryRun) {
    console.log(`[dry-run] Would fetch the npm downloads of ${name}`);
    return;
  }

  const today = new Date();
  const end = dayKey(today);
  const [rangeData, pointData, allTimeData] = await Promise.all([
    fetchRangeDownloads(name, dayKey(daysBefore(today, rangeDays)), end),
    fetchPointDownloads(name, dayKey(addMonths(today, -totalMonths)), end),
    fetchAllTimeDownloads(name, today),
  ]);
  if (!rangeData) {
    console.log(`npm has no download data for ${name} yet: new packages appear after npm publishes their first daily count, usually within 1-2 days.`);
    return;
  }

  const rows = rangeData.downloads.map((r) => ({ day: String(r.day), downloads: Number(r.downloads) || 0 }));
  rows.sort((a, b) => a.day.localeCompare(b.day));

  // npm reports 0 for the latest days until it publishes their counts: mark the trailing zero days as pending.
  const pendingDays = findPendingDays(rows);
  const { total, avg, min, max } = summarize(rows.filter((r) => !pendingDays.has(r.day)));

  const dayWidth = Math.max(3, ...rows.map((r) => r.day.length));
  const downloadStrings = rows.map((r) => formatNumber(r.downloads));
  const downloadsWidth = Math.max('DOWNLOADS'.length, ...downloadStrings.map((s) => s.length));
  const rangeStart = rows[0]?.day ?? rangeData.start;
  const rangeEnd = rows.at(-1)?.day ?? rangeData.end;

  console.log(style.bold(style.cyan(`npm downloads (last ${rangeDays} days + today)`)));
  console.log(`${style.dim('Package:')} ${rangeData.package}`);
  console.log(`${style.dim('Range:  ')} ${rangeStart} .. ${rangeEnd}`);
  console.log('');

  console.log(`${style.dim(padRight('DAY', dayWidth))} ${style.dim(padLeft('DOWNLOADS', downloadsWidth))}`);
  console.log(style.dim(`${'-'.repeat(dayWidth)} ${'-'.repeat(downloadsWidth)}`));

  rows.forEach((r, i) => {
    const renderedDownloads = pendingDays.has(r.day) ? style.dim(padLeft('pending', downloadsWidth)) : padLeft(downloadStrings[i], downloadsWidth);
    console.log(`${padRight(r.day, dayWidth)} ${renderedDownloads}`);
  });

  console.log('');
  console.log(style.dim('Summary'));
  if (pendingDays.size > 0) {
    console.log(style.dim(`Pending:  npm has not published the count of ${[...pendingDays].toSorted((a, b) => a.localeCompare(b)).join(', ')} yet`));
  }
  console.log(`${style.dim('Total:   ')} ${style.bold(style.green(formatNumber(total)))}`);
  console.log(`${style.dim('Avg/day: ')} ${style.yellow(formatNumber(avg))}`);
  console.log(`${style.dim('Min:     ')} ${formatNumber(min.downloads)} (${min.day})`);
  console.log(`${style.dim('Max:     ')} ${formatNumber(max.downloads)} (${max.day})`);
  if (pointData) {
    console.log(`${style.dim(padRight(`Last ${totalMonths}m:`, 9))} ${style.bold(style.green(formatNumber(pointData.downloads)))} (${pointData.start} .. ${pointData.end})`);
  }
  if (allTimeData) {
    console.log(`${style.dim('All time:')} ${style.bold(style.green(formatNumber(allTimeData.downloads)))} (${allTimeData.start} .. ${allTimeData.end})`);
  }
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
    await printDownloads(pkgPath, args.includes('--dry-run') || args.includes('-n'));
    return 0;
  } catch (err) {
    console.error(err instanceof Error ? err.stack : String(err));
    return 1;
  }
}

// `import.meta.main` needs Node.js 22.18 or 24.2; older runtimes fall back to comparing the executed script path.
if (import.meta.main ?? path.resolve(process.argv[1] ?? '') === import.meta.filename) process.exitCode = await main();
