import clsx from 'clsx';
import { formatAmount } from '../../utils/sheetFormat';

// ─── Summary banner ───────────────────────────────────────────────────────────
export const SummaryBanner = ({ title, totalSales, totalProfit, meta }) => (
    <div className="bg-gradient-to-r from-blue-700 to-blue-600 rounded-2xl p-6 text-white">
        <h3 className="text-base font-bold mb-4 uppercase tracking-wide">{title}</h3>
        <div className="flex flex-wrap gap-3 md:gap-4">
            <div className="bg-yellow-500 rounded-xl px-4 py-3 md:px-5 min-w-[140px] md:min-w-[150px]">
                <p className="text-sm text-yellow-100 font-medium">Total Sales</p>
                <p className="text-xl font-bold">{formatAmount(totalSales)}</p>
                {meta && <p className="text-xs text-yellow-200 mt-1">{meta}</p>}
            </div>
            <div className="bg-green-600 rounded-xl px-4 py-3 md:px-5 min-w-[140px] md:min-w-[150px]">
                <p className="text-sm text-green-100 font-medium">Total Profit</p>
                <p className="text-xl font-bold">{formatAmount(totalProfit)}</p>
            </div>
        </div>
    </div>
);

// ─── Table components (screen only) ──────────────────────────────────────────
export const TableHeader = ({ children }) => (
    <thead className="sticky top-0 z-10">
        <tr>{children}</tr>
    </thead>
);

export const Th = ({ children, sticky }) => (
    <th className={clsx(
        'px-2 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200',
        sticky && 'sticky left-0 z-30 w-36'
    )}>
        {children}
    </th>
);

export const ThLast = ({ children }) => (
    <th className="px-2 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-blue-200 w-24">
        {children}
    </th>
);

export const CategoryRow = ({ name, count, catSales, catProfit, colSpan }) => (
    <tr className="bg-gray-100">
        <td
            colSpan={colSpan}
            className="px-4 py-3 text-sm font-bold text-gray-800 uppercase tracking-wide sticky left-0 border-l-4 border-blue-500 bg-gray-100 border-b border-gray-200"
        >
            <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2">
                    <span>{name}</span>
                    <span className="text-xs bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full font-normal normal-case">
                        {count} items
                    </span>
                </div>
                <div className="flex flex-wrap gap-2">
                    <span className="text-xs bg-yellow-100 text-yellow-800 px-3 py-1 rounded-full font-semibold normal-case">
                        Sales: {formatAmount(catSales)}
                    </span>
                    <span className="text-xs bg-green-100 text-green-800 px-3 py-1 rounded-full font-semibold normal-case">
                        Profit: {formatAmount(catProfit)}
                    </span>
                </div>
            </div>
        </td>
    </tr>
);
