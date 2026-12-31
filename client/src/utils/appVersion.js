// Build identity injected by vite.config.js (`define`). The guards keep this
// safe in any context where the globals were not injected.
export const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '';
export const APP_COMMIT = typeof __APP_COMMIT__ !== 'undefined' ? __APP_COMMIT__ : '';
export const APP_BUILT_AT = typeof __APP_BUILT_AT__ !== 'undefined' ? __APP_BUILT_AT__ : '';

/** "v1.4.0 · a3f9c21", just "a3f9c21" when untagged, or "dev" with neither. */
export function formatVersion(version = APP_VERSION, commit = APP_COMMIT) {
  const parts = [version && `v${version}`, commit].filter(Boolean);
  return parts.length ? parts.join(' · ') : 'dev';
}

export const APP_VERSION_LABEL = formatVersion();

/** "24 Oct 2026, 3:02 PM IST" from an ISO timestamp; '' when missing or invalid. */
export function formatBuiltAt(iso = APP_BUILT_AT) {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return '';
  const text = new Intl.DateTimeFormat('en-IN', {
    day: '2-digit', month: 'short', year: 'numeric',
    hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata',
  }).format(d);
  return `${text.replace(/\b(am|pm)\b/, (m) => m.toUpperCase())} IST`;
}

export const APP_BUILT_AT_LABEL = formatBuiltAt();

/** "built today", "1 day old", "N days old"; '' when missing or invalid. */
export function formatBuildAge(iso = APP_BUILT_AT, now = Date.now()) {
  const built = iso ? Date.parse(iso) : NaN;
  if (Number.isNaN(built)) return '';
  const days = Math.max(0, Math.floor((now - built) / 86_400_000));
  if (days === 0) return 'built today';
  return days === 1 ? '1 day old' : `${days} days old`;
}

/** The build a crash report came from: "v1.4.0 · a3f9c21 · 3 days old". */
export function reportVersion() {
  return [APP_VERSION_LABEL, formatBuildAge()].filter(Boolean).join(' · ');
}
