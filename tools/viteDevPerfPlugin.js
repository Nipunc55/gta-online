import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const MAX_BODY_BYTES = 512 * 1024;
const MAX_SESSIONS_PER_FEATURE = 5;

/**
 * Sanitize a feature folder slug to `[a-z0-9-_]{1,48}`.
 * @param {string|undefined|null} raw
 * @param {string} fallback
 * @returns {string}
 */
function sanitizeFeature(raw, fallback = 'default') {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-_]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-_]+|[-_]+$/g, '')
    .slice(0, 48);
  return cleaned || fallback;
}

/**
 * Sanitize session ID to `[a-zA-Z0-9_-]{4,64}`.
 * @param {string|undefined|null} raw
 * @returns {string}
 */
function sanitizeSessionId(raw) {
  if (typeof raw === 'string') {
    const cleaned = raw.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
    if (cleaned.length >= 4) return cleaned;
  }
  return new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
}

/**
 * Read current git branch safely for "auto" feature naming.
 * @param {string} rootDir
 * @returns {string}
 */
function getGitBranch(rootDir) {
  try {
    const out = execSync('git rev-parse --abbrev-ref HEAD', {
      cwd: rootDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore']
    }).trim();
    if (!out || out === 'HEAD') return 'default';
    return sanitizeFeature(out, 'default');
  } catch {
    return 'default';
  }
}

/**
 * Keep at most `MAX_SESSIONS_PER_FEATURE` newest `session-*.jsonl` files inside a feature dir.
 * @param {string} featureDir
 */
function rotateSessionFiles(featureDir) {
  try {
    const files = fs
      .readdirSync(featureDir, { withFileTypes: true })
      .filter((d) => d.isFile() && /^session-[a-zA-Z0-9_-]+\.jsonl$/.test(d.name))
      .map((d) => {
        const fullPath = path.join(featureDir, d.name);
        const stat = fs.statSync(fullPath);
        return { name: d.name, fullPath, mtimeMs: stat.mtimeMs };
      })
      .sort((a, b) => (b.name !== a.name ? b.name.localeCompare(a.name) : b.mtimeMs - a.mtimeMs));

    for (let i = MAX_SESSIONS_PER_FEATURE; i < files.length; i++) {
      fs.unlinkSync(files[i].fullPath);
    }
  } catch {
    // Non-fatal cleanup error
  }
}

/**
 * Update `logs/perf/index.json` with the latest metrics for each feature folder.
 * @param {string} perfRoot
 * @param {string} feature
 * @param {string} sessionFileName
 * @param {Record<string, any>} summary
 */
function updatePerfIndex(perfRoot, feature, sessionFileName, summary) {
  const indexPath = path.join(perfRoot, 'index.json');
  let current = { updatedAt: new Date().toISOString(), features: {} };
  try {
    if (fs.existsSync(indexPath)) {
      const parsed = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        current = {
          updatedAt: parsed.updatedAt || new Date().toISOString(),
          features: parsed.features && typeof parsed.features === 'object' ? parsed.features : {}
        };
      }
    }
  } catch {
    // Recreate index on parse failure
  }

  const overall = summary?.overall || {};
  const resources = summary?.resources || {};
  current.updatedAt = new Date().toISOString();
  current.features[feature] = {
    latestSummary: `${feature}/latest-summary.json`,
    latestSession: `${feature}/${sessionFileName}`,
    updatedAt: summary?.updatedAt || current.updatedAt,
    durationSec: summary?.durationSec ?? 0,
    avgFps: overall.avgFps ?? null,
    p10Fps: overall.p10Fps ?? null,
    avgSimMs: overall.avgSimMs ?? null,
    avgRenderMs: overall.avgRenderMs ?? null,
    avgDrawCalls: overall.avgDrawCalls ?? null,
    maxDrawCalls: overall.maxDrawCalls ?? null,
    texEnd: resources.texEnd ?? null,
    heapEndMb: resources.heapEndMb ?? null
  };

  fs.writeFileSync(indexPath, JSON.stringify(current, null, 2) + '\n', 'utf8');
}

/**
 * Update `logs/qa/index.json` with the latest QA report summary for each feature folder.
 */
function updateQaIndex(qaRoot, feature, report) {
  const indexPath = path.join(qaRoot, 'index.json');
  let current = { updatedAt: new Date().toISOString(), features: {} };
  try {
    if (fs.existsSync(indexPath)) {
      const parsed = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        current = {
          updatedAt: parsed.updatedAt || new Date().toISOString(),
          features: parsed.features && typeof parsed.features === 'object' ? parsed.features : {}
        };
      }
    }
  } catch {
    // Recreate index on parse failure
  }

  current.updatedAt = new Date().toISOString();
  current.features[feature] = {
    latestReport: `${feature}/latest-qa.json`,
    updatedAt: report?.updatedAt || current.updatedAt,
    durationSec: report?.durationSec ?? 0,
    verdict: report?.verdict || 'PASS',
    anomalyTotal: report?.anomalyTotal ?? 0,
    counts: report?.counts || null,
    anomalyCounts: report?.anomalyCounts || null
  };

  fs.mkdirSync(qaRoot, { recursive: true });
  fs.writeFileSync(indexPath, JSON.stringify(current, null, 2) + '\n', 'utf8');
}

/**
 * Shared JSON POST body reader for dev telemetry endpoints.
 */
function handleJsonPost(server, routePath, onPayload) {
  server.middlewares.use(routePath, (req, res, next) => {
    if (req.method !== 'POST') {
      if (req.method === 'OPTIONS') {
        res.statusCode = 204;
        res.end();
        return;
      }
      return next();
    }

    let totalBytes = 0;
    const chunks = [];
    let aborted = false;

    req.on('data', (chunk) => {
      if (aborted) return;
      totalBytes += chunk.length;
      if (totalBytes > MAX_BODY_BYTES) {
        aborted = true;
        res.statusCode = 413;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ ok: false, error: 'Payload too large' }));
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (aborted) return;
      let payload;
      try {
        payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ ok: false, error: 'Invalid JSON' }));
        return;
      }

      if (!payload || typeof payload !== 'object') {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ ok: false, error: 'Invalid payload object' }));
        return;
      }

      onPayload(payload, res);
    });
  });
}

/**
 * Dev-only Vite plugin that exposes `POST /__dev-perf-log` and `POST /__dev-qa-log`
 * to persist per-feature performance & AI QA telemetry into `logs/perf/` and `logs/qa/`.
 */
export function devPerfLogPlugin() {
  let rootDir = process.cwd();
  let gitBranch = 'default';

  return {
    name: 'gta-dev-perf-log',
    apply: 'serve',

    config(userConfig, { command }) {
      if (command !== 'serve') return undefined;
      rootDir = userConfig.root ? path.resolve(userConfig.root) : process.cwd();
      gitBranch = getGitBranch(rootDir);
      return {
        define: {
          __DEV_GIT_BRANCH__: JSON.stringify(gitBranch)
        }
      };
    },

    configureServer(server) {
      const perfRoot = path.resolve(rootDir, 'logs', 'perf');
      const qaRoot = path.resolve(rootDir, 'logs', 'qa');

      handleJsonPost(server, '/__dev-perf-log', (payload, res) => {
        const rawFeature = payload.feature === 'auto' || !payload.feature ? gitBranch : payload.feature;
        const feature = sanitizeFeature(rawFeature, gitBranch || 'default');
        const sessionId = sanitizeSessionId(payload.sessionId);

        const featureDir = path.resolve(perfRoot, feature);
        if (!featureDir.startsWith(perfRoot + path.sep)) {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: false, error: 'Invalid feature path' }));
          return;
        }

        try {
          fs.mkdirSync(featureDir, { recursive: true });
          const sessionFileName = `session-${sessionId}.jsonl`;
          const sessionFilePath = path.join(featureDir, sessionFileName);
          if (Array.isArray(payload.events) && payload.events.length > 0) {
            const lines = payload.events.map((ev) => JSON.stringify(ev)).join('\n') + '\n';
            fs.appendFileSync(sessionFilePath, lines, 'utf8');
            rotateSessionFiles(featureDir);
          }

          if (payload.summary && typeof payload.summary === 'object') {
            const summaryPath = path.join(featureDir, 'latest-summary.json');
            fs.writeFileSync(summaryPath, JSON.stringify(payload.summary, null, 2) + '\n', 'utf8');
            updatePerfIndex(perfRoot, feature, sessionFileName, payload.summary);
          }

          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: true, feature, sessionId }));
        } catch (err) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: false, error: err?.message || 'Write failed' }));
        }
      });

      handleJsonPost(server, '/__dev-qa-log', (payload, res) => {
        const rawFeature = payload.feature === 'auto' || !payload.feature ? gitBranch : payload.feature;
        const feature = sanitizeFeature(rawFeature, gitBranch || 'default');
        const featureDir = path.resolve(qaRoot, feature);
        if (!featureDir.startsWith(qaRoot + path.sep)) {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: false, error: 'Invalid feature path' }));
          return;
        }

        try {
          fs.mkdirSync(featureDir, { recursive: true });
          const reportPath = path.join(featureDir, 'latest-qa.json');
          fs.writeFileSync(reportPath, JSON.stringify(payload, null, 2) + '\n', 'utf8');
          updateQaIndex(qaRoot, feature, payload);

          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: true, feature }));
        } catch (err) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: false, error: err?.message || 'Write failed' }));
        }
      });
    }
  };
}
