import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

// Vitest runs from the client/ folder (see vite.config.js), so the path is stable.
const css = readFileSync('src/index.css', 'utf8');

// jsdom cannot lay anything out, so this guards the rule itself: if someone removes it, popups go back to
// leaving an un-blurred strip above the iPhone Safari toolbar.
describe('full-screen overlays (iPhone Safari toolbar gap)', () => {
  const rule = /@supports\s*\(height:\s*100lvh\)\s*\{\s*\.fixed\.inset-0\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';

  it('stretches every `fixed inset-0` overlay to the large viewport height so it reaches under the toolbar', () => {
    expect(rule).toMatch(/height:\s*100lvh/);
  });

  it('keeps the popup centred in the visible part (bottom padding = hidden toolbar height, at least 1rem)', () => {
    expect(rule).toMatch(/padding-bottom:\s*max\(1rem,\s*calc\(100lvh - 100dvh\)\)/);
    expect(rule).toMatch(/box-sizing:\s*border-box/);
  });

  it('sits outside any @layer so it overrides Tailwind utilities such as h-full and p-4', () => {
    const before = css.slice(0, css.indexOf('@supports (height: 100lvh)'));
    const opens = (before.match(/@layer[^{]*\{/g) || []).length;
    const closes = (before.match(/\}/g) || []).length;
    expect(css.indexOf('@supports (height: 100lvh)')).toBeGreaterThan(-1);
    // every @layer block above has been closed again by the time the rule starts
    expect(closes).toBeGreaterThanOrEqual(opens);
    expect(/@layer[^{]*\{(?:[^{}]|\{[^{}]*\})*@supports \(height: 100lvh\)/.test(css)).toBe(false);
  });
});

describe('one table style', () => {
  it('centres every heading and value', () => {
    expect(css).toMatch(/table th,\s*table td\s*\{\s*text-align:\s*center;/);
  });

  it('leaves category label rows on the left', () => {
    expect(css).toMatch(/table td\.group-label\s*\{\s*text-align:\s*left;/);
  });
});
