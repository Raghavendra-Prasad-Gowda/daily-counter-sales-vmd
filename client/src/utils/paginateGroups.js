const sizeOf = (page) => page.reduce((sum, [, rows]) => sum + rows.length, 0);

/**
 * Pages `[name, rows]` groups without ever splitting one: a page takes whole groups until the next would pass
 * `pageSize` (a single larger group gets a page of its own).
 */
export const paginateGroups = (groups, page, pageSize) => {
    const pages = [];
    let current = [];
    groups.forEach((group) => {
        if (current.length && sizeOf(current) + group[1].length > pageSize) {
            pages.push(current);
            current = [];
        }
        current.push(group);
    });
    if (current.length) pages.push(current);

    const shown = pages[page - 1] || [];
    const from = pages.slice(0, page - 1).reduce((sum, earlier) => sum + sizeOf(earlier), 0);
    return { shown, totalPages: pages.length || 1, from, to: from + sizeOf(shown) };
};
