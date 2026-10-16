/**
 * Ledger column filters — shared between the filter bar and the ledger page.
 */

export const EMPTY_FILTERS = {
    type: '',
    from: '',
    to: '',
    created_by: '',
    product_id: '',
    q: '',
    min_amount: '',
    max_amount: '',
};

/** Query params for the filters that are set (blank ones are left out). */
export const filtersToParams = (filters) =>
    Object.fromEntries(
        Object.entries(filters)
            .filter(([, v]) => String(v).trim() !== '')
            .map(([k, v]) => [k, String(v).trim()])
    );

export const countActiveFilters = (filters) => Object.keys(filtersToParams(filters)).length;
