'use strict';

/**
 * Users API Tests
 * Suite: User Management Routes (/api/users)
 *
 * Covers: GET /api/users, PUT /api/users/:id,
 *         POST /api/users/:id/reset-password, DELETE /api/users/:id
 */

const { expect } = require('@playwright/test');
const { setupSuite } = require('../helpers/test-setup');

const { test, ctx, makeAdminToken, makeSalespersonToken } = setupSuite();

// ─── GET /api/users ───────────────────────────────────────────────────────────

test.describe('GET /api/users', () => {


});

// ─── PUT /api/users/:id ───────────────────────────────────────────────────────

test.describe('PUT /api/users/:id', () => {




});

// ─── POST /api/users/:id/reset-password ──────────────────────────────────────

test.describe('POST /api/users/:id/reset-password', () => {




});

// ─── DELETE /api/users/:id ────────────────────────────────────────────────────

test.describe('DELETE /api/users/:id', () => {





});
