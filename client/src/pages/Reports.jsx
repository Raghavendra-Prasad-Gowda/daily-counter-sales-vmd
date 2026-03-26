import React, { useState, useEffect, useRef } from 'react';
import api from '../api/axios';
import {
    Calendar, Printer, BarChart3, Users, User, AlertCircle,
    ChevronDown, ChevronRight, ChevronsDown, ChevronsUp
} from 'lucide-react';
import clsx from 'clsx';
import Notification from '../components/Notification';
import { getIndiaDate } from '../utils/dateUtils';

const getYesterday = () => {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
};

const fmt = (v) => {
    if (v === null || v === undefined) return '—';
    const n = parseFloat(v);
    return isNaN(n) ? '—' : n.toFixed(2);
};

const currency = (v) =>
    (parseFloat(v) || 0).toLocaleString('en-IN', { style: 'currency', currency: 'INR' });

// ─── Shared date-label helper ─────────────────────────────────────────────────
const buildDateLabel = (fromDate, toDate) => {
    if (fromDate === toDate) {
        return new Date(fromDate + 'T00:00:00').toLocaleDateString('en-IN', {
            weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
        });
    }
    const f = new Date(fromDate + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
    const t = new Date(toDate + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
    return `${f} — ${t}`;
};

// ─── Date Range Picker ────────────────────────────────────────────────────────
const DateRangePicker = ({ fromDate, toDate, maxDate, onChange }) => (
    <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-gray-400" />
            <span className="text-sm font-medium text-gray-600">From:</span>
            <div className="flex items-center bg-white px-3 py-2 md:py-3 rounded-lg border border-gray-200 shadow-sm min-h-[44px]">
                <input
                    type="date" value={fromDate} max={maxDate}
                    onChange={e => {
                        const val = e.target.value;
                        onChange(val, val > toDate ? val : toDate);
                    }}
                    className="outline-none text-gray-700 font-medium touch-manipulation"
                />
            </div>
        </div>
        <div className="flex items-center gap-2">
            <span className="text-sm font-medium text-gray-600">To:</span>
            <div className="flex items-center bg-white px-3 py-2 md:py-3 rounded-lg border border-gray-200 shadow-sm min-h-[44px]">
                <input
                    type="date" value={toDate} min={fromDate} max={maxDate}
                    onChange={e => {
                        const val = e.target.value;
                        onChange(val < fromDate ? val : fromDate, val);
                    }}
                    className="outline-none text-gray-700 font-medium touch-manipulation"
                />
            </div>
        </div>
    </div>
);

// ─── Category row (shared between both reports) ───────────────────────────────
const CategoryRow = ({ name, count, catSales, catProfit, collapsed, onToggle, colSpan }) => (
    <tr className="bg-gray-100 hover:bg-gray-200">
        <td
            colSpan={colSpan}
            className="px-4 py-3 text-sm font-bold text-gray-800 uppercase tracking-wide sticky left-0 border-l-4 border-blue-500 bg-gray-100 hover:bg-gray-200 border-b border-gray-200"
        >
            <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                    <button onClick={onToggle} className="p-1 touch-manipulation">
                        {collapsed
                            ? <ChevronRight className="w-5 h-5 text-blue-600" />
                            : <ChevronDown className="w-5 h-5 text-blue-600" />}
                    </button>
                    <span>{name}</span>
                    <span className="text-xs bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full font-normal normal-case ml-1">
                        {count} items
                    </span>
                </div>
                <div className="flex flex-wrap gap-2">
                    <span className="text-xs bg-yellow-100 text-yellow-800 px-3 py-1 rounded-full font-semibold normal-case">
                        Sales: {currency(catSales)}
                    </span>
                    <span className="text-xs bg-green-100 text-green-800 px-3 py-1 rounded-full font-semibold normal-case">
                        Profit: {currency(catProfit)}
                    </span>
                </div>
            </div>
        </td>
    </tr>
);

// ─── Expand / Collapse toolbar ────────────────────────────────────────────────
const CollapseToolbar = ({ onExpand, onCollapse }) => (
    <div className="flex gap-2 p-3 border-b border-gray-200 bg-gray-50 print:hidden">
        <button
            onClick={onExpand}
            className="flex items-center gap-2 px-4 py-2 md:py-2.5 bg-white text-gray-700 hover:bg-gray-100 rounded-lg text-sm font-medium border border-gray-200 touch-manipulation min-h-[44px]"
        >
            <ChevronsDown className="w-4 h-4" /> Expand All
        </button>
        <button
            onClick={onCollapse}
            className="flex items-center gap-2 px-4 py-2 md:py-2.5 bg-white text-gray-700 hover:bg-gray-100 rounded-lg text-sm font-medium border border-gray-200 touch-manipulation min-h-[44px]"
        >
            <ChevronsUp className="w-4 h-4" /> Collapse All
        </button>
    </div>
);

// ─── Summary card (matching Grand Total style from AggregatedInventory) ───────
const SummaryBanner = ({ title, totalSales, totalProfit, meta }) => (
    <div className="bg-gradient-to-r from-blue-700 to-blue-600 rounded-2xl p-6 text-white print:hidden">
        <h3 className="text-base font-bold mb-4 uppercase tracking-wide">{title}</h3>
        <div className="flex flex-wrap gap-3 md:gap-4">
            <div className="bg-yellow-500 rounded-xl px-4 py-3 md:px-5 min-w-[140px] md:min-w-[150px]">
                <p className="text-sm text-yellow-100 font-medium">Total Sales</p>
                <p className="text-xl font-bold">{currency(totalSales)}</p>
                {meta && <p className="text-xs text-yellow-200 mt-1">{meta}</p>}
            </div>
            <div className="bg-green-600 rounded-xl px-4 py-3 md:px-5 min-w-[140px] md:min-w-[150px]">
                <p className="text-sm text-green-100 font-medium">Total Profit</p>
                <p className="text-xl font-bold">{currency(totalProfit)}</p>
            </div>
        </div>
    </div>
);

// ─── Counter Sales Report ─────────────────────────────────────────────────────
const CounterSalesReport = () => {
    const yesterday = getYesterday();
    const [fromDate, setFromDate] = useState(yesterday);
    const [toDate, setToDate] = useState(yesterday);
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(false);
    const [notification, setNotification] = useState(null);
    const [collapsed, setCollapsed] = useState({});
    const abortRef = useRef(null);

    const isSingleDay = fromDate === toDate;
    const dateLabel = buildDateLabel(fromDate, toDate);

    useEffect(() => {
        if (abortRef.current) abortRef.current.abort();
        const ctrl = new AbortController();
        abortRef.current = ctrl;

        setLoading(true);
        const url = isSingleDay
            ? `/api/reports/daily/${fromDate}`
            : `/api/reports/daily/${fromDate}/${toDate}`;

        api.get(url, { signal: ctrl.signal })
            .then(res => {
                setData(res.data);
                // First category expanded, rest collapsed
                const cats = {};
                let first = true;
                (res.data?.items || []).forEach(item => {
                    const cat = item.category || 'Uncategorised';
                    if (!(cat in cats)) { cats[cat] = !first; first = false; }
                });
                setCollapsed(cats);
            })
            .catch(err => {
                if (err.name !== 'CanceledError' && err.name !== 'AbortError') {
                    setData(null);
                    setNotification({ type: 'error', message: 'Failed to load report.' });
                }
            })
            .finally(() => setLoading(false));

        return () => ctrl.abort();
    }, [fromDate, toDate]);

    const toggle = name => setCollapsed(p => ({ ...p, [name]: !p[name] }));
    const expandAll = () => setCollapsed(p => Object.fromEntries(Object.keys(p).map(k => [k, false])));
    const collapseAll = () => setCollapsed(p => Object.fromEntries(Object.keys(p).map(k => [k, true])));

    // Group and sort items by category
    const grouped = (() => {
        if (!data?.items) return [];
        const map = {};
        data.items
            .filter(i => parseFloat(i.sold_qty) !== 0 || parseFloat(i.total_sales) !== 0)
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
    // columns: Product + Total Stock Received + Sold Qty + (Remaining only single day) + Price + Sales + Profit
    const colCount = isSingleDay ? 7 : 6;

    return (
        <div className="space-y-5">
            {notification && (
                <Notification type={notification.type} message={notification.message} onClose={() => setNotification(null)} />
            )}

            {/* Controls */}
            <div className="bg-slate-50/80 backdrop-blur-sm rounded-xl shadow-sm border border-slate-200 p-5 print:hidden">
                <div className="flex flex-col md:flex-row md:items-center gap-4 flex-wrap">
                    <DateRangePicker
                        fromDate={fromDate} toDate={toDate} maxDate={yesterday}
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
                <p className="text-xs text-amber-700 mt-3">
                    ⚠ Today is excluded — data is only valid after all shifts are finalized.
                </p>
            </div>

            {/* Print Header */}
            <div className="hidden print:block print-header">
                <h1 className="text-2xl font-extrabold text-gray-900">Counter Sales Report</h1>
                <p className="text-gray-600 text-sm mt-1">{dateLabel}</p>
            </div>

            {/* Summary banner */}
            {!loading && hasData && (
                <SummaryBanner
                    title="Period Summary"
                    totalSales={data.totalAmount}
                    totalProfit={data.totalProfit}
                    meta={isSingleDay ? '1 day' : `${data.days || ''} days`}
                />
            )}

            {/* Print summary */}
            {!loading && hasData && (
                <div className="hidden print:grid print:grid-cols-2 print:gap-4 print-summary">
                    <div className="border border-gray-300 rounded p-3">
                        <p className="text-xs text-gray-600 uppercase">Total Sales</p>
                        <p className="text-xl font-bold">{currency(data.totalAmount)}</p>
                    </div>
                    <div className="border border-gray-300 rounded p-3">
                        <p className="text-xs text-gray-600 uppercase">Total Profit</p>
                        <p className="text-xl font-bold">{currency(data.totalProfit)}</p>
                    </div>
                </div>
            )}

            {loading && (
                <div className="flex flex-col items-center justify-center py-16 gap-4 bg-white rounded-2xl border border-gray-200 shadow-md">
                    <span className="text-5xl animate-bounce">📦</span>
                    <p className="text-blue-700 font-semibold">Loading report…</p>
                </div>
            )}

            {!loading && !hasData && data !== null && (
                <div className="flex flex-col items-center justify-center py-16 text-gray-400 bg-white rounded-2xl border border-gray-200 shadow-md">
                    <AlertCircle className="w-10 h-10 mb-2" />
                    <p className="text-lg font-medium">No data found for this period.</p>
                </div>
            )}

            {/* Table matching AggregatedInventory style */}
            {!loading && hasData && (
                <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden print:shadow-none print:rounded-none print-table-container">
                    <CollapseToolbar onExpand={expandAll} onCollapse={collapseAll} />

                    <div className="overflow-x-auto overflow-y-auto max-h-[65vh]" style={{ WebkitOverflowScrolling: 'touch' }}>
                        <table className="min-w-full text-sm border-separate border-spacing-0">
                            <thead className="sticky top-0 z-10">
                                <tr>
                                    <th className="px-2 py-2 text-center font-bold text-blue-800 bg-blue-50 w-36 text-xs uppercase tracking-wide sticky left-0 z-30 border-b-2 border-r border-blue-200">
                                        Product
                                    </th>
                                    <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">
                                        Total Stock<br />Received
                                    </th>
                                    <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">
                                        Sold<br />Qty
                                    </th>
                                    {isSingleDay && (
                                        <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">
                                            Remaining<br />Stock
                                        </th>
                                    )}
                                    <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">
                                        Price<br />(₹)
                                    </th>
                                    <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 w-24 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">
                                        Sales<br />(₹)
                                    </th>
                                    <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 w-24 text-xs uppercase tracking-wide border-b-2 border-blue-200">
                                        Profit<br />(₹)
                                    </th>
                                </tr>
                            </thead>
                            <tbody className="bg-white">
                                {grouped.map(cat => {
                                    const isCollapsed = !!collapsed[cat.name];
                                    const catSales = cat.items.reduce((s, i) => s + (parseFloat(i.total_sales) || 0), 0);
                                    const catProfit = cat.items.reduce((s, i) => s + (parseFloat(i.total_profit) || 0), 0);
                                    return (
                                        <React.Fragment key={cat.name}>
                                            <CategoryRow
                                                name={cat.name}
                                                count={cat.items.length}
                                                catSales={catSales}
                                                catProfit={catProfit}
                                                collapsed={isCollapsed}
                                                onToggle={() => toggle(cat.name)}
                                                colSpan={colCount}
                                            />
                                            {!isCollapsed && cat.items.map((item, idx) => {
                                                const sold = parseFloat(item.sold_qty) || 0;
                                                return (
                                                    <tr key={idx} className="hover:bg-gray-50">
                                                        <td className="px-2 py-2 text-sm font-medium text-gray-900 sticky left-0 bg-white z-[1] border-b border-gray-200 text-center">
                                                            <span className="block">{item.productType || item.productName}</span>
                                                            {item.unit && <span className="block text-xs text-gray-500">{item.unit}</span>}
                                                        </td>
                                                        <td className="px-4 py-2 text-center text-sm text-gray-700 border-b border-gray-200">
                                                            {fmt(item.total_flow)}
                                                        </td>
                                                        <td className={clsx(
                                                            'px-4 py-2 text-center text-sm font-bold bg-orange-50 border-b border-gray-200',
                                                            sold < 0 ? 'text-red-600' : 'text-orange-700'
                                                        )}>
                                                            {fmt(item.sold_qty)}
                                                        </td>
                                                        {isSingleDay && (
                                                            <td className="px-4 py-2 text-center text-sm font-bold text-teal-700 bg-teal-50 border-b border-gray-200">
                                                                {fmt(item.night_stock)}
                                                            </td>
                                                        )}
                                                        <td className="px-4 py-2 text-center text-sm font-bold text-gray-700 bg-purple-50 border-b border-gray-200">
                                                            {fmt(item.price)}
                                                        </td>
                                                        <td className="px-4 py-2 text-center text-sm font-bold text-gray-900 bg-yellow-50 border-b border-gray-200 whitespace-nowrap">
                                                            {currency(item.total_sales)}
                                                        </td>
                                                        <td className="px-4 py-2 text-center text-sm font-bold text-green-700 bg-green-50 border-b border-gray-200 whitespace-nowrap">
                                                            {currency(item.total_profit)}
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
    );
};

// ─── Salesperson Report ───────────────────────────────────────────────────────
const SalespersonReport = () => {
    const today = getIndiaDate();
    const [fromDate, setFromDate] = useState(today);
    const [toDate, setToDate] = useState(today);
    const [users, setUsers] = useState([]);
    const [selectedUserId, setSelectedUserId] = useState('');
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(false);
    const [notification, setNotification] = useState(null);
    const [collapsed, setCollapsed] = useState({});
    const abortRef = useRef(null);

    // Fetch non-admin users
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

    useEffect(() => {
        if (!selectedUserId) return;
        if (abortRef.current) abortRef.current.abort();
        const ctrl = new AbortController();
        abortRef.current = ctrl;

        setLoading(true);
        api.get(`/api/reports/salespersons/${fromDate}/${toDate}`, { signal: ctrl.signal })
            .then(res => {
                setData(res.data);
                const sp = (res.data?.salespersons || []).find(s => String(s.userId) === selectedUserId);
                if (sp) {
                    const cats = {};
                    let first = true;
                    sp.products.forEach(p => {
                        const cat = p.category || 'Uncategorised';
                        if (!(cat in cats)) { cats[cat] = !first; first = false; }
                    });
                    setCollapsed(cats);
                }
            })
            .catch(err => {
                if (err.name !== 'CanceledError' && err.name !== 'AbortError') {
                    setData(null);
                    setNotification({ type: 'error', message: 'Failed to load report.' });
                }
            })
            .finally(() => setLoading(false));

        return () => ctrl.abort();
    }, [fromDate, toDate, selectedUserId]);

    const toggle = name => setCollapsed(p => ({ ...p, [name]: !p[name] }));
    const expandAll = () => setCollapsed(p => Object.fromEntries(Object.keys(p).map(k => [k, false])));
    const collapseAll = () => setCollapsed(p => Object.fromEntries(Object.keys(p).map(k => [k, true])));

    // Find selected salesperson & group products by category
    const sp = data?.salespersons?.find(s => String(s.userId) === selectedUserId);
    const grouped = (() => {
        if (!sp?.products?.length) return [];
        const map = {};
        sp.products
            .filter(p => parseFloat(p.sold_qty) !== 0 || parseFloat(p.total_sales) !== 0)
            .forEach(p => {
                const cat = p.category || 'Uncategorised';
                if (!map[cat]) map[cat] = [];
                map[cat].push(p);
            });
        return Object.entries(map);
    })();

    const hasData = grouped.length > 0;

    return (
        <div className="space-y-5">
            {notification && (
                <Notification type={notification.type} message={notification.message} onClose={() => setNotification(null)} />
            )}

            {/* Controls */}
            <div className="bg-slate-50/80 backdrop-blur-sm rounded-xl shadow-sm border border-slate-200 p-5 print:hidden">
                <div className="flex flex-col md:flex-row md:items-center gap-4 flex-wrap">
                    <DateRangePicker
                        fromDate={fromDate} toDate={toDate} maxDate={today}
                        onChange={(f, t) => { setFromDate(f); setToDate(t); }}
                    />
                    {/* Salesperson dropdown */}
                    <div className="flex items-center gap-3">
                        <User className="w-4 h-4 text-gray-400" />
                        <span className="text-sm font-medium text-gray-600">Salesperson:</span>
                        <div className="flex items-center bg-white px-3 py-2 md:py-3 rounded-lg border border-gray-200 shadow-sm min-h-[44px]">
                            <select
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

            {/* Print Header */}
            <div className="hidden print:block print-header">
                <h1 className="text-2xl font-extrabold text-gray-900">
                    Salesperson Report — {selectedUser?.username}
                </h1>
                <p className="text-gray-600 text-sm mt-1">{dateLabel}</p>
            </div>

            {/* Summary banner */}
            {!loading && hasData && (
                <SummaryBanner
                    title={`${selectedUser?.username} — Summary`}
                    totalSales={sp.totalSales}
                    totalProfit={sp.totalProfit}
                    meta={isSingleDay ? '1 day' : `${data?.days || ''} days`}
                />
            )}

            {/* Print summary */}
            {!loading && hasData && (
                <div className="hidden print:grid print:grid-cols-2 print:gap-4 print-summary">
                    <div className="border border-gray-300 rounded p-3">
                        <p className="text-xs text-gray-600 uppercase">Total Sales</p>
                        <p className="text-xl font-bold">{currency(sp.totalSales)}</p>
                    </div>
                    <div className="border border-gray-300 rounded p-3">
                        <p className="text-xs text-gray-600 uppercase">Total Profit</p>
                        <p className="text-xl font-bold">{currency(sp.totalProfit)}</p>
                    </div>
                </div>
            )}

            {loading && (
                <div className="flex flex-col items-center justify-center py-16 gap-4 bg-white rounded-2xl border border-gray-200 shadow-md">
                    <span className="text-5xl animate-bounce">👤</span>
                    <p className="text-blue-700 font-semibold">Loading report…</p>
                </div>
            )}

            {!loading && !hasData && data !== null && selectedUserId && (
                <div className="flex flex-col items-center justify-center py-16 text-gray-400 bg-white rounded-2xl border border-gray-200 shadow-md">
                    <AlertCircle className="w-10 h-10 mb-2" />
                    <p className="text-lg font-medium">
                        No sales data found for {selectedUser?.username}.
                    </p>
                </div>
            )}

            {/* Table: Product | Sold Qty | Price | Sales | Profit */}
            {!loading && hasData && (
                <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden print:shadow-none print:rounded-none print-table-container">
                    <CollapseToolbar onExpand={expandAll} onCollapse={collapseAll} />

                    <div className="overflow-x-auto overflow-y-auto max-h-[65vh]" style={{ WebkitOverflowScrolling: 'touch' }}>
                        <table className="min-w-full text-sm border-separate border-spacing-0">
                            <thead className="sticky top-0 z-10">
                                <tr>
                                    <th className="px-2 py-2 text-center font-bold text-blue-800 bg-blue-50 w-36 text-xs uppercase tracking-wide sticky left-0 z-30 border-b-2 border-r border-blue-200">
                                        Product
                                    </th>
                                    <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">
                                        Sold<br />Qty
                                    </th>
                                    <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">
                                        Price<br />(₹)
                                    </th>
                                    <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 w-24 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">
                                        Sales<br />(₹)
                                    </th>
                                    <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 w-24 text-xs uppercase tracking-wide border-b-2 border-blue-200">
                                        Profit<br />(₹)
                                    </th>
                                </tr>
                            </thead>
                            <tbody className="bg-white">
                                {grouped.map(([catName, products]) => {
                                    const isCollapsed = !!collapsed[catName];
                                    const catSales = products.reduce((s, p) => s + (parseFloat(p.total_sales) || 0), 0);
                                    const catProfit = products.reduce((s, p) => s + (parseFloat(p.total_profit) || 0), 0);
                                    return (
                                        <React.Fragment key={catName}>
                                            <CategoryRow
                                                name={catName}
                                                count={products.length}
                                                catSales={catSales}
                                                catProfit={catProfit}
                                                collapsed={isCollapsed}
                                                onToggle={() => toggle(catName)}
                                                colSpan={5}
                                            />
                                            {!isCollapsed && products.map((p, idx) => {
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
                                                            {fmt(p.sold_qty)}
                                                        </td>
                                                        <td className="px-4 py-2 text-center text-sm font-bold text-gray-700 bg-purple-50 border-b border-gray-200">
                                                            {fmt(p.price)}
                                                        </td>
                                                        <td className="px-4 py-2 text-center text-sm font-bold text-gray-900 bg-yellow-50 border-b border-gray-200 whitespace-nowrap">
                                                            {currency(p.total_sales)}
                                                        </td>
                                                        <td className="px-4 py-2 text-center text-sm font-bold text-green-700 bg-green-50 border-b border-gray-200 whitespace-nowrap">
                                                            {currency(p.total_profit)}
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
    );
};

// ─── Main Reports Page ────────────────────────────────────────────────────────
const TABS = [
    { id: 'counter', label: 'Counter Sales Report', icon: BarChart3, description: 'Total sold & sales across all shifts for any date range' },
    { id: 'salesperson', label: 'Salesperson Report', icon: Users, description: 'Individual salesperson sales, earnings & profit' }
];

const Reports = () => {
    const [activeTab, setActiveTab] = useState('counter');

    return (
        <div className="space-y-6">
            {/* Page Header */}
            <div className="bg-slate-50/80 backdrop-blur-sm rounded-xl shadow-sm border border-slate-200 p-6 flex flex-col items-center gap-2 print:hidden">
                <h2 className="text-3xl font-extrabold text-gray-900">Reports</h2>
                <p className="text-sm text-gray-500">Generate and print sales reports for any date range</p>
            </div>

            {/* Tab Switcher */}
            <div className="print:hidden">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {TABS.map(tab => {
                        const Icon = tab.icon;
                        const active = activeTab === tab.id;
                        return (
                            <button
                                key={tab.id}
                                onClick={() => setActiveTab(tab.id)}
                                className={clsx(
                                    'flex items-center gap-4 p-4 md:p-5 rounded-xl border-2 text-left transition-all touch-manipulation min-h-[64px]',
                                    active
                                        ? 'border-blue-500 bg-blue-50 shadow-md'
                                        : 'border-gray-200 bg-white hover:border-blue-300 hover:bg-blue-50/50'
                                )}
                            >
                                <div className={clsx(
                                    'w-10 h-10 md:w-11 md:h-11 rounded-xl flex items-center justify-center shrink-0',
                                    active ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-500'
                                )}>
                                    <Icon className="w-5 h-5" />
                                </div>
                                <div>
                                    <p className={clsx('font-bold text-sm md:text-base', active ? 'text-blue-800' : 'text-gray-700')}>
                                        {tab.label}
                                    </p>
                                    <p className="text-xs text-gray-500 mt-0.5">{tab.description}</p>
                                </div>
                                {active && <div className="ml-auto w-2 h-2 rounded-full bg-blue-500 shrink-0" />}
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Active Report */}
            {activeTab === 'counter' ? <CounterSalesReport /> : <SalespersonReport />}
        </div>
    );
};

export default Reports;
