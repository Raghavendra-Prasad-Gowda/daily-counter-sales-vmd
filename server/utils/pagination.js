/**
 * pagination.js — shared page/limit parsing for list endpoints.
 * Same contract as the audit-log list: 1-based `page`, `limit` capped at 100.
 */

const DEFAULT_PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 100;

/** Reads `page` and `limit` from a query object, falling back to safe defaults. */
const parsePaging = (query = {}, defaultLimit = DEFAULT_PAGE_SIZE) => {
    const page = Math.max(1, parseInt(query.page, 10) || 1);
    const limit = Math.min(MAX_PAGE_SIZE, Math.max(1, parseInt(query.limit, 10) || defaultLimit));
    return { page, limit };
};

/** Builds the pagination block; a page past the end is clamped to the last page. */
const buildPagination = ({ page, limit, total }) => {
    const totalPages = Math.max(1, Math.ceil(total / limit));
    return { total, page: Math.min(page, totalPages), limit, totalPages };
};

module.exports = { parsePaging, buildPagination, DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE };
