// Reads every page of a paged list endpoint and returns them as one array, so a screen can show a single
// scrolling list instead of a pager. `fetchPage(page)` must resolve to an axios-style `{ data }` whose
// `data.pagination.totalPages` says how many pages exist; `pick(data)` returns that page's rows.
// `first` is page 1's whole response (totals, balances and other fields live there).
export const fetchAllPages = async (fetchPage, pick) => {
    const first = await fetchPage(1);
    const rows = [...(pick(first.data) || [])];
    const totalPages = first.data.pagination?.totalPages ?? 1;
    for (let page = 2; page <= totalPages; page += 1) {
        const next = await fetchPage(page);
        rows.push(...(pick(next.data) || []));
    }
    return { first: first.data, rows };
};
