/**
 * Prev / Next pager with a "Showing a–b of N" summary.
 * `pagination` is the server block `{ total, page, limit, totalPages }`.
 * Renders nothing when there are no rows; the buttons only appear when there is more than one page.
 */
const Pagination = ({ pagination, onPageChange, noun = 'items' }) => {
    if (!pagination || pagination.total <= 0) return null;

    const { total, page, limit, totalPages } = pagination;
    const from = (page - 1) * limit + 1;
    const to = Math.min(page * limit, total);

    return (
        <div className="px-4 md:px-6 py-4 border border-gray-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 bg-white rounded-xl shadow-sm">
            <span className="text-xs md:text-sm text-gray-600">
                Showing <span className="font-semibold">{from}–{to}</span> of <span className="font-semibold">{total}</span> {noun}
            </span>
            {totalPages > 1 && (
                <div className="flex items-center justify-between sm:justify-end gap-2 md:gap-3">
                    <button
                        type="button"
                        onClick={() => onPageChange(page - 1)}
                        disabled={page <= 1}
                        className="px-3 md:px-4 py-2 text-sm whitespace-nowrap border border-gray-300 rounded-md text-gray-700 hover:bg-gray-100 disabled:opacity-40 disabled:cursor-not-allowed focus:outline-none"
                    >
                        ← Prev
                    </button>
                    <span className="text-xs md:text-sm text-gray-600 whitespace-nowrap">
                        Page <span className="font-semibold">{page}</span> / <span className="font-semibold">{totalPages}</span>
                    </span>
                    <button
                        type="button"
                        onClick={() => onPageChange(page + 1)}
                        disabled={page >= totalPages}
                        className="px-3 md:px-4 py-2 text-sm whitespace-nowrap border border-gray-300 rounded-md text-gray-700 hover:bg-gray-100 disabled:opacity-40 disabled:cursor-not-allowed focus:outline-none"
                    >
                        Next →
                    </button>
                </div>
            )}
        </div>
    );
};

export default Pagination;
