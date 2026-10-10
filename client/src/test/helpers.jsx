import { render } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';

export const ADMIN = { id: 1, username: 'boss', role: 'admin', isSuperAdmin: false, shift: null };
export const SUPER_ADMIN = { ...ADMIN, username: 'root', isSuperAdmin: true };
export const SALESPERSON = {
    id: 2, username: 'amy', role: 'salesperson', isSuperAdmin: false,
    shift: { id: 1, name: 'Morning', display_order: 1, is_last_shift: false },
};

/** Shows the current location so tests can assert on redirects. */
export const LocationProbe = () => {
    const loc = useLocation();
    return <div data-testid="location">{loc.pathname}{loc.search}</div>;
};

/**
 * Renders `ui` at `route` inside a MemoryRouter. The element is mounted on `path`
 * (default: matches everything) and a LocationProbe is rendered alongside it.
 */
export const renderAt = (ui, { route = '/', path = '*' } = {}) =>
    render(
        <MemoryRouter initialEntries={[route]}>
            <LocationProbe />
            <Routes>
                <Route path={path} element={ui} />
                <Route path="*" element={null} />
            </Routes>
        </MemoryRouter>
    );

/** Builds a vi-mockable axios-like error. */
export const apiError = (status, message, extra = {}) =>
    Object.assign(new Error(message || `HTTP ${status}`), { response: { status, data: { message } }, ...extra });

/** The form control that follows a (non-associated) <label>, as used throughout the admin pages. */
export const fieldByLabel = (container, text) => {
    const labels = Array.from(container.querySelectorAll('label')).filter((l) => l.textContent.trim() === text);
    if (labels.length === 0) throw new Error(`No label "${text}"`);
    const label = labels[0];
    return label.nextElementSibling || label.parentElement.querySelector('input,select,textarea');
};
