/* global __DEV_GIT_BRANCH__ */

/**
 * Parse a boolean-like Vite environment variable string safely.
 * @param {string|boolean|undefined|null} value
 * @param {boolean} fallback
 * @returns {boolean}
 */
export function parseEnvBool(value, fallback = false) {
  if (typeof value === 'boolean') return value;
  if (typeof value !== 'string') return fallback;

  const normalized = value.trim().toLowerCase();
  if (normalized === 'true' || normalized === '1' || normalized === 'yes' || normalized === 'on') {
    return true;
  }
  if (normalized === 'false' || normalized === '0' || normalized === 'no' || normalized === 'off') {
    return false;
  }
  return fallback;
}

/**
 * Sanitize a feature folder name to safe lowercase slug characters `[a-z0-9-_]`.
 * @param {string|undefined|null} raw
 * @param {string} fallback
 * @returns {string}
 */
export function sanitizeFeatureName(raw, fallback = 'default') {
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

function resolvePerfFeature() {
  if (typeof window !== 'undefined') {
    try {
      const urlParam = new URLSearchParams(window.location.search).get('perfFeature');
      if (urlParam && urlParam.trim()) {
        return sanitizeFeatureName(urlParam, 'default');
      }
    } catch {
      // Ignore malformed URL search params
    }
  }

  const envFeature = import.meta.env.VITE_DEV_PERF_FEATURE;
  if (typeof envFeature === 'string') {
    const trimmed = envFeature.trim();
    if (trimmed && trimmed.toLowerCase() !== 'auto') {
      return sanitizeFeatureName(trimmed, 'default');
    }
  }

  if (typeof __DEV_GIT_BRANCH__ !== 'undefined') {
    return sanitizeFeatureName(__DEV_GIT_BRANCH__, 'default');
  }

  return 'default';
}

export const IS_DEV_MODE = parseEnvBool(
  import.meta.env.VITE_DEV_MODE,
  Boolean(import.meta.env.DEV)
);

export const DEV_CONFIG = Object.freeze({
  enabled: IS_DEV_MODE,
  showStats: IS_DEV_MODE && parseEnvBool(import.meta.env.VITE_DEV_STATS, true),
  perfLog: IS_DEV_MODE && parseEnvBool(import.meta.env.VITE_DEV_PERF_LOG, true),
  qaLog: IS_DEV_MODE && parseEnvBool(import.meta.env.VITE_DEV_QA_LOG, true),
  debugAI: IS_DEV_MODE && parseEnvBool(import.meta.env.VITE_DEV_DEBUG_AI, true),
  perfFeature: resolvePerfFeature(),
  mode: import.meta.env.MODE || (IS_DEV_MODE ? 'development' : 'production')
});
