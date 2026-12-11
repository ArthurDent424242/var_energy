import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const ENTSOE_DOMAIN = '10Y1001A1001A82H';
const TENANT_ID = 'EykeL1N6UaSLntzWV9tqRviPRct08ZpuZaTbzTXwYWheKLuz7h';
const TARIFF_ID = '0e54e80c-7992-4da2-a957-5ef20b7cd480';
const ZIP_CODE = '45889';
const DSO_CODE = '9900221000006';
const CITY = 'Gelsenkirchen';

const REQUEST_DELAY_MS = 150;
const FETCH_TIMEOUT_MS = 20000;

function parseNonNegativeInt(raw, fallback) {
  if (raw === undefined || raw === '') return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isNaN(parsed) ? fallback : Math.max(0, parsed);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function loadEnvLocalFallback() {
  const envPath = path.join(ROOT_DIR, '.env.local');
  if (!fs.existsSync(envPath)) return;

  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!process.env[key]) {
      process.env[key] = value;
    }
  }
}

function formatUtcDate(date) {
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function addUtcDays(dateStr, delta) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta, 0, 0, 0));
  return formatUtcDate(dt);
}

function toEntsoePeriod(dateStr) {
  return `${dateStr.replace(/-/g, '')}0000`;
}

function buildDateRange(daysBack, daysForward) {
  const now = new Date();
  const todayUtc = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0),
  );
  const todayStr = formatUtcDate(todayUtc);
  const yesterdayStr = addUtcDays(todayStr, -1);

  const dates = [];
  for (let offset = -daysBack; offset <= daysForward; offset++) {
    dates.push(addUtcDays(todayStr, offset));
  }
  return { todayStr, yesterdayStr, dates };
}

function isRecentDate(dateStr, yesterdayStr) {
  return dateStr >= yesterdayStr;
}

function fileExistsNonEmpty(filePath) {
  try {
    return fs.statSync(filePath).size > 0;
  } catch {
    return false;
  }
}

async function fetchEntsoeForDate(dateStr, apiKey, outDir) {
  const nextDateStr = addUtcDays(dateStr, 1);
  const periodStart = toEntsoePeriod(dateStr);
  const periodEnd = toEntsoePeriod(nextDateStr);
  const url =
    `https://web-api.tp.entsoe.eu/api?securityToken=${encodeURIComponent(apiKey)}` +
    `&documentType=A44&in_Domain=${ENTSOE_DOMAIN}&out_Domain=${ENTSOE_DOMAIN}` +
    `&periodStart=${periodStart}&periodEnd=${periodEnd}`;

  const response = await fetch(url, {
    headers: { Accept: 'application/xml, text/xml' },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });

  if (!response.ok) {
    console.warn(`[ENTSO-E] ${dateStr}: HTTP ${response.status} (skipping)`);
    return false;
  }

  const xml = await response.text();
  if (!xml.includes('<TimeSeries')) {
    console.warn(`[ENTSO-E] ${dateStr}: no TimeSeries data yet (skipping)`);
    return false;
  }

  fs.writeFileSync(path.join(outDir, `${dateStr}.xml`), xml, 'utf8');
  return true;
}

async function fetchPreisenergieTariffs(apiKey, outDir) {
  const url = `https://portal.preisenergie.de/dynamic-tariffs/external-api/v1/tenants/${TENANT_ID}/tariffs`;
  const response = await fetch(url, {
    headers: {
      'x-pe-tenant-api-key': apiKey,
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });

  if (!response.ok) {
    console.warn(`[Preisenergie] tariffs: HTTP ${response.status} (skipping)`);
    return false;
  }

  const data = await response.json();
  if (!Array.isArray(data)) {
    console.warn('[Preisenergie] tariffs: unexpected non-array payload');
    return false;
  }

  fs.writeFileSync(
    path.join(outDir, 'tariffs.json'),
    JSON.stringify(data, null, 2),
    'utf8',
  );
  return true;
}

async function fetchPreisenergieForDate(dateStr, apiKey, outDir) {
  const nextDateStr = addUtcDays(dateStr, 1);
  const validFrom = `${dateStr}T00:00:00Z`;
  const validTo = `${nextDateStr}T00:00:00Z`;
  const url =
    `https://portal.preisenergie.de/dynamic-tariffs/external-api/v1/tenants/${TENANT_ID}/tariffs/${TARIFF_ID}/prices` +
    `?zip_code=${ZIP_CODE}&dso_code=${DSO_CODE}&city=${encodeURIComponent(CITY)}` +
    `&valid_from=${encodeURIComponent(validFrom)}&valid_to=${encodeURIComponent(validTo)}`;

  const response = await fetch(url, {
    headers: {
      'x-pe-tenant-api-key': apiKey,
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });

  if (!response.ok) {
    console.warn(`[Preisenergie] ${dateStr}: HTTP ${response.status} (skipping)`);
    return false;
  }

  const data = await response.json();
  if (!Array.isArray(data) || data.length === 0) {
    console.warn(`[Preisenergie] ${dateStr}: empty array (skipping)`);
    return false;
  }

  fs.writeFileSync(
    path.join(outDir, `${dateStr}.json`),
    JSON.stringify(data, null, 2),
    'utf8',
  );
  return true;
}

function listDateFiles(dir, regex) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((name) => regex.test(name))
    .map((name) => name.replace(/\.(xml|json)$/, ''))
    .sort();
}

async function main() {
  loadEnvLocalFallback();

  const entsoeKey = (process.env.ENTSOE_API_KEY || '').trim();
  const preisenergieKey = (process.env.PREISENERGIE_API_KEY || '').trim();

  if (!entsoeKey && !preisenergieKey) {
    console.error(
      'Error: Neither ENTSOE_API_KEY nor PREISENERGIE_API_KEY is set (checked process.env and .env.local).',
    );
    process.exit(1);
  }

  const daysBack = parseNonNegativeInt(process.env.DAYS_BACK, 5);
  const daysForward = parseNonNegativeInt(process.env.DAYS_FORWARD, 2);

  const dataDir = path.join(ROOT_DIR, 'public', 'data');
  const entsoeDir = path.join(dataDir, 'entsoe');
  const preisenergieDir = path.join(dataDir, 'preisenergie');
  fs.mkdirSync(entsoeDir, { recursive: true });
  fs.mkdirSync(preisenergieDir, { recursive: true });

  const { todayStr, yesterdayStr, dates } = buildDateRange(daysBack, daysForward);
  console.log(
    `Fetching market data for ${dates[0]} .. ${dates[dates.length - 1]} (today UTC: ${todayStr})`,
  );

  let entsoeFetched = 0;
  let entsoeSkipped = 0;
  let preisFetched = 0;
  let preisSkipped = 0;

  const runEntsoe = async () => {
    if (!entsoeKey) {
      console.warn('ENTSOE_API_KEY not set; skipping ENTSO-E fetch.');
      return;
    }
    for (const dateStr of dates) {
      const targetPath = path.join(entsoeDir, `${dateStr}.xml`);
      if (!isRecentDate(dateStr, yesterdayStr) && fileExistsNonEmpty(targetPath)) {
        entsoeSkipped++;
        continue;
      }
      try {
        const ok = await fetchEntsoeForDate(dateStr, entsoeKey, entsoeDir);
        if (ok) entsoeFetched++;
      } catch (err) {
        console.warn(`[ENTSO-E] ${dateStr}: ${err instanceof Error ? err.message : err}`);
      }
      await sleep(REQUEST_DELAY_MS);
    }
  };

  const runPreisenergie = async () => {
    if (!preisenergieKey) {
      console.warn('PREISENERGIE_API_KEY not set; skipping Preisenergie fetch.');
      return;
    }
    try {
      await fetchPreisenergieTariffs(preisenergieKey, preisenergieDir);
    } catch (err) {
      console.warn(`[Preisenergie] tariffs: ${err instanceof Error ? err.message : err}`);
    }
    await sleep(REQUEST_DELAY_MS);

    for (const dateStr of dates) {
      const targetPath = path.join(preisenergieDir, `${dateStr}.json`);
      if (!isRecentDate(dateStr, yesterdayStr) && fileExistsNonEmpty(targetPath)) {
        preisSkipped++;
        continue;
      }
      try {
        const ok = await fetchPreisenergieForDate(dateStr, preisenergieKey, preisenergieDir);
        if (ok) preisFetched++;
      } catch (err) {
        console.warn(`[Preisenergie] ${dateStr}: ${err instanceof Error ? err.message : err}`);
      }
      await sleep(REQUEST_DELAY_MS);
    }
  };

  await Promise.all([runEntsoe(), runPreisenergie()]);

  const entsoeDates = listDateFiles(entsoeDir, /^\d{4}-\d{2}-\d{2}\.xml$/);
  const preisenergieDates = listDateFiles(preisenergieDir, /^\d{4}-\d{2}-\d{2}\.json$/);

  const meta = {
    generatedAt: new Date().toISOString(),
    entsoeDates,
    preisenergieDates,
  };
  fs.writeFileSync(path.join(dataDir, 'meta.json'), JSON.stringify(meta, null, 2), 'utf8');

  console.log(
    `Summary -> ENTSO-E: fetched ${entsoeFetched}, skipped ${entsoeSkipped}, total ${entsoeDates.length} | ` +
      `Preisenergie: fetched ${preisFetched}, skipped ${preisSkipped}, total ${preisenergieDates.length}`,
  );

  if (entsoeDates.length === 0 && preisenergieDates.length === 0) {
    console.error('Error: No ENTSO-E or Preisenergie data files were produced.');
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Fatal error in fetch-data:', err);
  process.exit(1);
});
