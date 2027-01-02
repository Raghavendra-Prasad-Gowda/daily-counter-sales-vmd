import React, { useState, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import api from '../../api/axios';
import { Calendar, Printer, AlertCircle } from 'lucide-react';
import clsx from 'clsx';
import Notification from '../Notification';
import DateRangePicker from '../DateRangePicker';
import { getIndiaDate, getYesterday } from '../../utils/dateUtils';
import { formatQty, formatAmount } from '../../utils/sheetFormat';
import { buildDateLabel } from './reportDates';
import { SummaryBanner, TableHeader, Th, ThLast, CategoryRow } from './ReportParts';
import PrintCounterReport from './PrintCounterReport';

// ─── Counter Sales Report ─────────────────────────────────────────────────────
const CounterSalesReport = () => {
    const yesterday = getYesterday();
    // The Dashboard links here with ?date=; that day may be today, which the picker otherwise stops short of
    const [searchParams] = useSearchParams();
    const linked = searchParams.get('date');
    const linkedDate = /^\d{4}-\d{2}-\d{2}$/.test(linked ?? '') && linked <= getIndiaDate() ? linked : null;
    const maxDate = linkedDate && linkedDate > yesterday ? linkedDate : yesterday;
    const [fromDate, setFromDate] = useState(linkedDate ?? yesterday);
    const [toDate, setToDate] = useState(linkedDate ?? yesterday);
    const [data, setData] = useState(null);
    // Key of the request whose answer is on screen; loading while it differs
    // from the current one (derived, so the effect never sets state synchronously).
    const [loadedKey, setLoadedKey] = useState(null);
    const [notification, setNotification] = useState(null);
    const abortRef = useRef(null);

    const isSingleDay = fromDate === toDate;
    const dateLabel = buildDateLabel(fromDate, toDate);
    const requestKey = `${fromDate}|${toDate}`;
    const loading = loadedKey !== requestKey;

    useEffect(() => {
        if (abortRef.current) abortRef.current.abort();
        const ctrl = new AbortController();
        abortRef.current = ctrl;
        const key = `${fromDate}|${toDate}`;

        const url = fromDate === toDate
            ? `/api/reports/daily/${fromDate}`
            : `/api/reports/daily/${fromDate}/${toDate}`;

        api.get(url, { signal: ctrl.signal })
            .then(res => setData(res.data))
            .catch(err => {
                if (err.name !== 'CanceledError' && err.name !== 'AbortError') {
                    setData(null);
                    setNotification({ type: 'error', message: 'Failed to load report.' });
                }
            })
            .finally(() => { if (!ctrl.signal.aborted) setLoadedKey(key); });

        return () => ctrl.abort();
    }, [fromDate, toDate]);

    const grouped = (() => {
        if (!data?.items) return [];
        const map = {};
        data.items
            .filter(i => (parseFloat(i.sold_qty) || 0) !== 0 || (parseFloat(i.total_sales) || 0) !== 0)
            .forEach(item => {
                const cat = item.category || 'Uncategorised';
                if (!map[cat]) map[cat] = { order: item.category_display_order ?? 999, items: [] };
                map[cat].items.push(item);
            });
        return Object.entries(map)
            .sort((a, b) => a[1].order - b[1].order)
            .map(([name, val]) => ({
                name,
                items: val.items.sort((a, b) => (a.product_display_order ?? 999) - (b.product_display_order ?? 999))
            }))
            .filter(c => c.items.length > 0);
    })();

    const hasData = grouped.length > 0;
    const colCount = isSingleDay ? 7 : 6;

    return (
        <div className="space-y-5">
            {notification && (
                <Notification type={notification.type} message={notification.message} onClose={() => setNotification(null)} />
            )}

            {/* ── Screen UI (hidden in print) ── */}
            <div className="no-print space-y-5">
                {/* Controls */}
                <div className="bg-slate-50/80 backdrop-blur-sm rounded-xl shadow-sm border border-slate-200 p-5">
                    <div className="flex flex-col md:flex-row md:items-center gap-4 flex-wrap">
                        <DateRangePicker
                            fromDate={fromDate} toDate={toDate} maxDate={maxDate}
                            onChange={(f, t) => { setFromDate(f); setToDate(t); }}
                        />
                        <div className="flex items-center gap-2 px-4 py-2 bg-amber-50 border border-amber-200 rounded-full text-amber-800 text-sm font-medium min-h-[44px]">
                            <Calendar className="w-4 h-4" />
                            {dateLabel}
                        </div>
                        <button
                            onClick={() => window.print()}
                            className="flex items-center gap-2 px-4 py-2 md:py-3 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors font-medium text-sm touch-manipulation min-h-[44px] md:ml-auto"
                        >
                            <Printer className="w-4 h-4" /> Print Report
                        </button>
                    </div>
                </div>

                {!loading && hasData && (
                    <SummaryBanner
                        title="Period Summary"
                        totalSales={data.totalAmount}
                        totalProfit={data.totalProfit}
                        meta={isSingleDay ? '1 day' : `${data.days || ''} days`}
                    />
                )}

                {loading && (
                    <div className="flex flex-col items-center justify-center py-16 gap-4 bg-white rounded-2xl border border-gray-200 shadow-md">
                        <span className="text-5xl animate-bounce">🥛</span>
                        <p className="text-blue-700 font-semibold">Loading report…</p>
                    </div>
                )}

                {!loading && !hasData && data !== null && (
                    <div className="flex flex-col items-center justify-center py-16 text-gray-400 bg-white rounded-2xl border border-gray-200 shadow-md">
                        <AlertCircle className="w-10 h-10 mb-2" />
                        <p className="text-lg font-medium">No data found for this period.</p>
                    </div>
                )}

                {!loading && hasData && (
                    <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
                        <div
                            className="overflow-x-auto overflow-y-auto max-h-[65vh]"
                            style={{ WebkitOverflowScrolling: 'touch' }}
                        >
                            <table className="min-w-full text-sm border-separate border-spacing-0">
                                <TableHeader>
                                    <Th sticky>Product</Th>
                                    <Th>Total Stock<br />Received</Th>
                                    <Th>Sold<br />Qty</Th>
                                    {isSingleDay && <Th>Remaining<br />Stock</Th>}
                                    <Th>Price<br />(₹)</Th>
                                    <Th>Sales<br />(₹)</Th>
                                    <ThLast>Profit<br />(₹)</ThLast>
                                </TableHeader>
                                <tbody className="bg-white">
                                    {grouped.map(cat => {
                                        const catSales = cat.items.reduce((s, i) => s + (parseFloat(i.total_sales) || 0), 0);
                                        const catProfit = cat.items.reduce((s, i) => s + (parseFloat(i.total_profit) || 0), 0);
                                        return (
                                            <React.Fragment key={cat.name}>
                                                <CategoryRow
                                                    name={cat.name}
                                                    count={cat.items.length}
                                                    catSales={catSales}
                                                    catProfit={catProfit}
                                                    colSpan={colCount}
                                                />
                                                {cat.items.map((item, idx) => {
                                                    const sold = parseFloat(item.sold_qty) || 0;
                                                    return (
                                                        <tr key={idx} className="hover:bg-gray-50">
                                                            <td className="px-2 py-2 text-sm font-medium text-gray-900 sticky left-0 bg-white z-[1] border-b border-gray-200 text-center">
                                                                <span className="block">{item.productType || item.productName}</span>
                                                                {item.unit && <span className="block text-xs text-gray-500">{item.unit}</span>}
                                                            </td>
                                                            <td className="px-4 py-2 text-center text-sm text-gray-700 border-b border-gray-200">
                                                                {formatQty(item.total_flow)}
                                                            </td>
                                                            <td className={clsx(
                                                                'px-4 py-2 text-center text-sm font-bold bg-orange-50 border-b border-gray-200',
                                                                sold < 0 ? 'text-red-600' : 'text-orange-700'
                                                            )}>
                                                                {formatQty(item.sold_qty)}
                                                            </td>
                                                            {isSingleDay && (
                                                                <td className="px-4 py-2 text-center text-sm font-bold text-teal-700 bg-teal-50 border-b border-gray-200">
                                                                    {formatQty(item.night_stock)}
                                                                </td>
                                                            )}
                                                            <td className="px-4 py-2 text-center text-sm font-bold text-gray-700 bg-purple-50 border-b border-gray-200">
                                                                {formatQty(item.price)}
                                                            </td>
                                                            <td className="px-4 py-2 text-center text-sm font-bold text-gray-900 bg-yellow-50 border-b border-gray-200 whitespace-nowrap">
                                                                {formatAmount(item.total_sales)}
                                                            </td>
                                                            <td className="px-4 py-2 text-center text-sm font-bold text-green-700 bg-green-50 border-b border-gray-200 whitespace-nowrap">
                                                                {formatAmount(item.total_profit)}
                                                            </td>
                                                        </tr>
                                                    );
                                                })}
                                            </React.Fragment>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    </div>
                )}
            </div>

            {/* ── Print-only clean report ── */}
            {!loading && hasData && (
                <PrintCounterReport
                    data={data}
                    grouped={grouped}
                    dateLabel={dateLabel}
                    isSingleDay={isSingleDay}
                />
            )}
        </div>
    );
};

export default CounterSalesReport;
