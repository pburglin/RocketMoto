#!/usr/bin/env node
// Read-only CLI: validates docs/catalog/*.json against matching basename reports.
// Usage: node scripts/check-catalog-batches.mjs <report-dir>
// No SQL generation or execution, no owner IDs, no network access.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { reviewedRow, verifyCatalogReport } from './build-catalog-import.mjs';

import { computeRm107CoverageSummary } from './catalog-reconcile.mjs';
import { decodePolyline5 } from './catalog-corridors.mjs';

const DEFAULT_CATALOG_DIR = resolve(fileURLToPath(new URL('../docs/catalog', import.meta.url)));

function safeMessage(err, fallback = 'Validation failed') {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  const cleaned = raw.replace(/[\u0000-\u001f\u007f]/gu, ' ').trim();
  return cleaned ? cleaned.slice(0, 200) : fallback;
}

function readJsonFile(filePath, label) {
  let stat;
  try {
    stat = statSync(filePath);
  } catch (err) {
    if (err && err.code === 'ENOENT') throw new Error(`Missing ${label}`);
    throw new Error(`Unreadable ${label}`);
  }
  if (!stat.isFile()) throw new Error(`${label} is not a regular file`);
  let text;
  try {
    text = readFileSync(filePath, 'utf8');
  } catch {
    throw new Error(`Unreadable ${label}`);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`Invalid JSON in ${label}`);
  }
}

export function checkCatalogBatches({ catalogDir = DEFAULT_CATALOG_DIR, reportDir } = {}) {
  if (typeof reportDir !== 'string' || !reportDir.trim()) {
    throw new Error('Report directory path is required');
  }
  let reportDirStat;
  try {
    reportDirStat = statSync(reportDir);
  } catch {
    throw new Error('Report directory does not exist or is unreadable');
  }
  if (!reportDirStat.isDirectory()) {
    throw new Error('Report path must be a directory');
  }

  let catalogFiles;
  try {
    catalogFiles = readdirSync(catalogDir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
      .map((entry) => entry.name)
      .sort();
  } catch {
    throw new Error('Catalog directory does not exist or is unreadable');
  }
  if (catalogFiles.length === 0) {
    throw new Error('No catalog JSON batches found');
  }

  const failures = [];
  const staged = [];
  const counts = {
    totalBatches: catalogFiles.length,
    readyBatches: 0,
    failedBatches: 0,
    routes: 0,
    photos: 0,
    tags: 0,
  };

  for (const name of catalogFiles) {
    try {
      const batch = readJsonFile(join(catalogDir, name), 'batch file');
      const report = readJsonFile(join(reportDir, name), 'report file');
      verifyCatalogReport(batch, report);
      const rows = batch.map((row, i) => {
        try {
          return reviewedRow(row);
        } catch (err) {
          throw new Error(`Row ${i + 1}: ${safeMessage(err)}`);
        }
      });
      for (const row of rows) {
        staged.push({
          ...row.details, distanceKm: row.distanceKm, durationMinutes: row.durationMinutes,
          cacheAligned: true, decodedGeometry: decodePolyline5(row.roadCache.polyline),
        });
      }
      counts.readyBatches += 1;
      counts.routes += rows.length;
      counts.photos += rows.reduce((sum, row) => sum + row.photos.length, 0);
      counts.tags += rows.reduce((sum, row) => sum + row.tags.length, 0);
    } catch (err) {
      counts.failedBatches += 1;
      failures.push({ batch: name, error: safeMessage(err) });
    }
  }

  // A partial denominator would hide missing data in failed batches.
  const coverage = failures.length ? null : computeRm107CoverageSummary(staged, { includeCohorts: false });
  return { ok: failures.length === 0, counts, failures, coverage };
}

function formatSummary(result) {
  const lines = [];
  for (const failure of result.failures) {
    lines.push(`FAIL ${failure.batch}: ${failure.error}`);
  }
  const { readyBatches, failedBatches, totalBatches, routes, photos, tags } = result.counts;
  lines.push(
    `Ready: ${readyBatches}/${totalBatches} batches, ${routes} routes, ${photos} photos, ${tags} tags (failed: ${failedBatches})`,
  );
  if (result.coverage) {
    lines.push('Staged ride briefing coverage (95% target)');
    for (const field of Object.values(result.coverage.fields)) {
      lines.push(`${field.label} ${field.presentCount}/${routes} ${field.meetsTarget ? 'met' : 'below target'}`);
    }
  }
  return lines.join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (args.length !== 1 || !args[0] || args[0].startsWith('-')) {
    console.error('Usage: node scripts/check-catalog-batches.mjs <report-dir>');
    process.exitCode = 1;
  } else {
    try {
      const result = checkCatalogBatches({ reportDir: resolve(args[0]) });
      console.log(formatSummary(result));
      if (!result.ok) process.exitCode = 1;
    } catch (err) {
      console.error(safeMessage(err));
      process.exitCode = 1;
    }
  }
}
