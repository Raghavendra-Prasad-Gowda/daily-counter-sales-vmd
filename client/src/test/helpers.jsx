/**
 * Shared test helpers.
 *
 *   mockApi()            — a stand-in for `src/api/axios` with vi.fn() verbs.
 *   renderWithProviders  — render inside a MemoryRouter (optionally at a route).
 *   fakeJwt()            — an unsigned JWT with a given expiry, for AuthContext.
 */
import React from 'react';
import { render } from '@testing-library/react';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { vi } from 'vitest';

export const mockApi = () => ({
  get: vi.fn(),
  post: vi.fn(),
  put: vi.fn(),
  patch: vi.fn(),
  delete: vi.fn(),
});

/** Render `ui` at `route`; `path` lets param routes (e.g. /customers/:id) resolve. */
export function renderWithProviders(ui, { route = '/', path = '*' } = {}) {
  return render(
    <MemoryRouter initialEntries={[route]}>
      <Routes>
        <Route path={path} element={ui} />
        <Route path="*" element={<div data-testid="elsewhere" />} />
      </Routes>
    </MemoryRouter>
  );
}

const b64 = (obj) => btoa(JSON.stringify(obj)).replace(/=+$/, '');
export const fakeJwt = (expSecondsFromNow = 3600) =>
  `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ id: 1, exp: Math.floor(Date.now() / 1000) + expSecondsFromNow })}.sig`;

export const resolved = (data) => Promise.resolve({ data });
export const rejected = (message, status = 400) =>
  Promise.reject({ response: { status, data: { message } } });

/**
 * Many forms in this app render <label> as a sibling of the control (no htmlFor),
 * so getByLabelText cannot find them. This finds the control next to a label's text.
 */
export function fieldByLabel(root, labelText) {
  const label = [...root.querySelectorAll('label')].find((l) => l.textContent.trim().startsWith(labelText));
  if (!label) throw new Error(`No label starting with "${labelText}"`);
  return label.parentElement.querySelector('input, select, textarea');
}
