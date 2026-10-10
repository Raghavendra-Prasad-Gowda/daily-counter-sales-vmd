import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, vi } from 'vitest';
import { cleanup } from '@testing-library/react';

// Production users are in India; keep date maths deterministic regardless of the CI machine.
process.env.TZ = 'Asia/Kolkata';

// jsdom gaps used by the app
if (!window.matchMedia) {
    window.matchMedia = (query) => ({
        matches: false, media: query, onchange: null,
        addEventListener: () => {}, removeEventListener: () => {},
        addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
    });
}
class NoopObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
}
window.ResizeObserver = window.ResizeObserver || NoopObserver;
window.IntersectionObserver = window.IntersectionObserver || NoopObserver;
window.scrollTo = vi.fn();
Element.prototype.scrollIntoView = Element.prototype.scrollIntoView || vi.fn();

beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
});

afterEach(() => {
    cleanup();
    vi.useRealTimers();
});
