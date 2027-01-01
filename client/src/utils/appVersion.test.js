import { describe, it, expect } from 'vitest';
import { formatVersion } from './appVersion';

describe('formatVersion', () => {
  it('joins tag and commit', () => expect(formatVersion('1.4.0', 'a3f9c21')).toBe('v1.4.0 · a3f9c21'));
  it('shows the commit alone when untagged', () => expect(formatVersion('', 'a3f9c21')).toBe('a3f9c21'));
  it('shows dev when neither is known', () => expect(formatVersion('', '')).toBe('dev'));
});

import { formatBuiltAt } from './appVersion';

describe('formatBuiltAt', () => {
  it('renders the build time in IST', () => {
    expect(formatBuiltAt('2026-10-24T09:32:00Z')).toBe('24 Oct 2026, 3:02 PM IST');
  });
  it('is empty for missing or invalid input', () => {
    expect(formatBuiltAt('')).toBe('');
    expect(formatBuiltAt('not-a-date')).toBe('');
  });
});

import { formatBuildAge, reportVersion, APP_VERSION_LABEL } from './appVersion';

describe('formatBuildAge', () => {
  const now = Date.parse('2026-10-24T12:00:00Z');
  it('counts whole days since the build', () => {
    expect(formatBuildAge('2026-10-24T09:00:00Z', now)).toBe('built today');
    expect(formatBuildAge('2026-10-23T09:00:00Z', now)).toBe('1 day old');
    expect(formatBuildAge('2026-10-20T09:00:00Z', now)).toBe('4 days old');
  });
  it('is empty for missing or invalid input', () => {
    expect(formatBuildAge('', now)).toBe('');
    expect(formatBuildAge('nope', now)).toBe('');
  });
  it('labels a crash report with the version first', () => {
    expect(reportVersion().startsWith(APP_VERSION_LABEL)).toBe(true);
  });
});
