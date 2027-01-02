import { ChevronLeft, ChevronRight } from 'lucide-react';

const BUTTON = 'flex items-center gap-1 px-3 py-1.5 text-sm font-medium text-gray-700 bg-white border border-gray-300 rounded-md hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed';

/**
 * The pager above the management tables, which page rows already loaded. Lists paged by the server use `Pagination`.
 * `from` is the zero-based index of the first row shown, `to` the count up to the last one.
 */
const TablePager = ({ from, to, total, page, totalPages, onPage }) => (
    <div className="bg-white rounded-lg shadow-sm border border-gray-200 px-6 py-3 flex items-center justify-between">
        <div className="text-sm text-gray-700">
            Showing <span className="font-medium">{from + 1}</span> to <span className="font-medium">{to}</span> of{' '}
            <span className="font-medium">{total}</span> results
        </div>
        <div className="flex items-center gap-2">
            <button onClick={() => onPage(Math.max(1, page - 1))} disabled={page === 1} className={BUTTON}>
                <ChevronLeft className="w-4 h-4" />
                Previous
            </button>
            <span className="text-sm text-gray-700">
                Page <span className="font-medium">{page}</span> of <span className="font-medium">{totalPages}</span>
            </span>
            <button onClick={() => onPage(Math.min(totalPages, page + 1))} disabled={page === totalPages} className={BUTTON}>
                Next
                <ChevronRight className="w-4 h-4" />
            </button>
        </div>
    </div>
);

export default TablePager;
