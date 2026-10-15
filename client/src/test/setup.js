import '@testing-library/jest-dom/vitest';
import { afterEach } from 'vitest';
import { cleanup } from '@testing-library/react';

// Vitest globals are on, but RTL's auto-cleanup only registers when it finds a global afterEach at import time.
afterEach(() => {
  cleanup();
  localStorage.clear();
  sessionStorage.clear();
});
