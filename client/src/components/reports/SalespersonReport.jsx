import React, { useState, useEffect, useRef } from 'react';
import api from '../../api/axios';
import { Printer, User, AlertCircle } from 'lucide-react';
import clsx from 'clsx';
import Notification from '../Notification';
import DateRangePicker from '../DateRangePicker';
import { getYesterday } from '../../utils/dateUtils';
import { formatQty, formatAmount } from '../../utils/sheetFormat';
import { buildDateLabel } from './reportDates';
import { SummaryBanner, TableHeader, Th, ThLast, CategoryRow } from './ReportParts';
import PrintSalespersonReport from './PrintSalespersonReport';

// ─── Salesperson Report ───────────────────────────────────────────────────────
const SalespersonReport = () => {
    const yesterday = getYesterday();
    const [fromDate, setFromDate] = useState(yesterday);
    const [toDate, setToDate] = useState(yesterday);
    const [users, setUsers] = useState([]);
    const [selectedUserId, setSelectedUserId] = useState('');
    const [data, setData] = useState(null);
    const [loadedKey, setLoadedKey] = useState(null);
    const [notification, setNotification] = useState(null);
    const abortRef = useRef(null);

    useEffect(() => {
        api.get('/api/users')
            .then(res => {
                const nonAdmins = (res.data || []).filter(u => u.role !== 'admin');
                setUsers(nonAdmins);
                if (nonAdmins.length > 0) setSelectedUserId(String(nonAdmins[0].id));
            })
            .catch(() => setUsers([]));
    }, []);

    const isSingleDay = fromDate === toDate;
    const dateLabel = buildDateLabel(fromDate, toDate);
    const selectedUser = users.find(u => String(u.id) === selectedUserId);
    const requestKey = `${fromDate}|${toDate}|${selectedUserId}`;
    const loading = Boolean(selectedUserId) && loadedKey !== requestKey;

    useEffect(() => {
        if (!selectedUserId) return;
        if (abortRef.current) abortRef.current.abort();
        const ctrl = new AbortController();
        abortRef.current = ctrl;
        const key = `${fromDate}|${toDate}|${selectedUserId}`;

        api.get(`/api/reports/salespersons/${fromDate}/${toDate}`, { signal: ctrl.signal })
            .then(res => setData(res.data))
            .catch(err => {
                if (err.name !== 'CanceledError' && err.name !== 'AbortError') {
                    setData(null);
                    setNotification({ type: 'error', message: 'Failed to load report.' });
                }
            })
            .finally(() => { if (!ctrl.signal.aborted) setLoadedKey(key); });

        return () => ctrl.abort();
    }, [fromDate, toDate, selectedUserId]);

    const sp = data?.salespersons?.find(s => String(s.userId) === selectedUserId);

    const grouped = (() => {
        if (!sp?.products?.length) return [];
        const map = {};
        sp.products
            .filter(p => (parseFloat(p.sold_qty) || 0) !== 0 || (parseFloat(p.total_sales) || 0) !== 0)
            .forEach(p => {
                const cat = p.category || 'Uncategorised';
                if (!map[cat]) map[cat] = { order: p.category_display_order ?? 999, products: [] };
                map[cat].products.push(p);
            });
        return Object.entries(map)
            .sort((a, b) => a[1].order - b[1].order)
            .map(([name, val]) => ({ name, products: val.products }))
            .filter(c => c.products.length > 0);
    })();

    const hasData = grouped.length > 0;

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
                            fromDate={fromDate} toDate={toDate} maxDate={yesterday}
                            onChange={(f, t) => { setFromDate(f); setToDate(t); }}
                        />
                        <div className="flex items-center gap-3">
                            <User className="w-4 h-4 text-gray-400" />
                            <span className="text-sm font-medium text-gray-600">Salesperson:</span>
                            <div className="flex items-center bg-white px-3 py-2 md:py-3 rounded-lg border border-gray-200 shadow-sm min-h-[44px]">
                                <select
                                    aria-label="Salesperson"
                                    value={selectedUserId}
                                    onChange={e => setSelectedUserId(e.target.value)}
                                    className="outline-none text-gray-700 font-medium pr-2 bg-transparent touch-manipulation"
                                >
                                    {users.map(u => (
                                        <option key={u.id} value={u.id}>{u.username}</option>
                                    ))}
                                </select>
                            </div>
                        </div>
                        {selectedUser && (
                            <div className="flex items-center gap-2 px-4 py-2 bg-blue-50/80 rounded-full border border-blue-100 min-h-[44px]">
                                <span className="text-sm font-medium text-blue-600">{selectedUser.username} •</span>
                                <span className="text-sm font-bold text-blue-800">{dateLabel}</span>
                            </div>
                        )}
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
                        title={`${selectedUser?.username} — Summary`}
                        totalSales={sp.totalSales}
                        totalProfit={sp.totalProfit}
                        meta={isSingleDay ? '1 day' : `${data?.days || ''} days`}
                    />
                )}

                {loading && (
                    <div className="flex flex-col items-center justify-center py-16 gap-4 bg-white rounded-2xl border border-gray-200 shadow-md">
                        <span className="text-5xl animate-bounce">🥛</span>
                        <p className="text-blue-700 font-semibold">Loading report…</p>
                    </div>
                )}

                {!loading && !hasData && data !== null && selectedUserId && (
                    <div className="flex flex-col items-center justify-center py-16 text-gray-400 bg-white rounded-2xl border border-gray-200 shadow-md">
                        <AlertCircle className="w-10 h-10 mb-2" />
                        <p className="text-lg font-medium">No sales data for {selectedUser?.username}.</p>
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
                                    <Th>Sold<br />Qty</Th>
                                    <Th>Price<br />(₹)</Th>
                                    <Th>Sales<br />(₹)</Th>
                                    <ThLast>Profit<br />(₹)</ThLast>
                                </TableHeader>
                                <tbody className="bg-white">
                                    {grouped.map(cat => {
                                        const catSales = cat.products.reduce((s, p) => s + (parseFloat(p.total_sales) || 0), 0);
                                        const catProfit = cat.products.reduce((s, p) => s + (parseFloat(p.total_profit) || 0), 0);
                                        return (
                                            <React.Fragment key={cat.name}>
                                                <CategoryRow
                                                    name={cat.name}
                                                    count={cat.products.length}
                                                    catSales={catSales}
                                                    catProfit={catProfit}
                                                    colSpan={5}
                                                />
                                                {cat.products.map((p, idx) => {
                                                    const sold = parseFloat(p.sold_qty) || 0;
                                                    return (
                                                        <tr key={idx} className="hover:bg-gray-50">
                                                            <td className="px-2 py-2 text-sm font-medium text-gray-900 sticky left-0 bg-white z-[1] border-b border-gray-200 text-center">
                                                                <span className="block">{p.productName}</span>
                                                                {p.unit && <span className="block text-xs text-gray-500">{p.unit}</span>}
                                                            </td>
                                                            <td className={clsx(
                                                                'px-4 py-2 text-center text-sm font-bold bg-orange-50 border-b border-gray-200',
                                                                sold < 0 ? 'text-red-600' : 'text-orange-700'
                                                            )}>
                                                                {formatQty(p.sold_qty)}
                                                            </td>
                                                            <td className="px-4 py-2 text-center text-sm font-bold text-gray-700 bg-purple-50 border-b border-gray-200">
                                                                {formatQty(p.price)}
                                                            </td>
                                                            <td className="px-4 py-2 text-center text-sm font-bold text-gray-900 bg-yellow-50 border-b border-gray-200 whitespace-nowrap">
                                                                {formatAmount(p.total_sales)}
                                                            </td>
                                                            <td className="px-4 py-2 text-center text-sm font-bold text-green-700 bg-green-50 border-b border-gray-200 whitespace-nowrap">
                                                                {formatAmount(p.total_profit)}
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
                <PrintSalespersonReport
                    sp={sp}
                    grouped={grouped}
                    dateLabel={dateLabel}
                    username={selectedUser?.username}
                />
            )}
        </div>
    );
};

export default SalespersonReport;
