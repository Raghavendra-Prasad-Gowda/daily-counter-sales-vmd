import React, { useState, useEffect, useRef } from 'react';
import api from '../api/axios';
import { useAuth } from '../context/AuthContext';
import {
    Calendar, Printer, FileText, TrendingUp,
    BarChart3, Users, Package, ChevronDown, ChevronRight
} from 'lucide-react';
import clsx from 'clsx';
import Notification from '../components/Notification';
import { getIndiaDate } from '../utils/dateUtils';

// Yesterday's date (max for Stock Report since today's data isn't finalized)
const getYesterday = () => {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
};

const fmt2 = (v) => (parseFloat(v) || 0).toFixed(2);
const currency = (v) =>
    (parseFloat(v) || 0).toLocaleString('en-IN', { style: 'currency', currency: 'INR' });

// ─── Date Range Picker ────────────────────────────────────────────────────────
const DateRangePicker = ({ fromDate, toDate, maxDate, onChange }) => {
    const handleFrom = (val) => {
        const newTo = val > toDate ? val : toDate;
        onChange(val, newTo);
    };
    const handleTo = (val) => {
        const newFrom = val < fromDate ? val : fromDate;
        onChange(newFrom, val);
    };

    return (
        <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
                <span className="text-sm font-medium text-gray-600">From:</span>
                <div className="flex items-center bg-white px-3 py-2 rounded-lg border border-gray-200 shadow-sm">
                    <input
                        type="date"
                        value={fromDate}
                        max={maxDate}
                        onChange={(e) => handleFrom(e.target.value)}
                        className="outline-none text-gray-700 font-medium"
                    />
                </div>
            </div>
            <div className="flex items-center gap-2">
                <span className="text-sm font-medium text-gray-600">To:</span>
                <div className="flex items-center bg-white px-3 py-2 rounded-lg border border-gray-200 shadow-sm">
                    <input
                        type="date"
                        value={toDate}
                        min={fromDate}
                        max={maxDate}
                        onChange={(e) => handleTo(e.target.value)}
                        className="outline-none text-gray-700 font-medium"
                    />
                </div>
            </div>
        </div>
    );
};

// ─── Summary Cards ────────────────────────────────────────────────────────────
const SummaryCards = ({ totalSales, totalProfit, dateLabel, subtitle }) => (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 print-summary">
        <div className="bg-gradient-to-br from-blue-500 to-blue-700 rounded-xl p-5 text-white shadow-md">
            <p className="text-blue-100 text-sm font-medium uppercase tracking-wide">Total Sales</p>
            <p className="text-3xl font-extrabold mt-1">{currency(totalSales)}</p>
            {subtitle && <p className="text-blue-200 text-xs mt-2">{subtitle}</p>}
        </div>
        <div className="bg-gradient-to-br from-emerald-500 to-green-700 rounded-xl p-5 text-white shadow-md">
            <p className="text-green-100 text-sm font-medium uppercase tracking-wide">Total Profit</p>
            <p className={clsx('text-3xl font-extrabold mt-1', parseFloat(totalProfit) < 0 && 'text-red-300')}>
                {currency(totalProfit)}
            </p>
            {dateLabel && <p className="text-green-200 text-xs mt-2">{dateLabel}</p>}
        </div>
    </div>
);

// ─── Stock Report ─────────────────────────────────────────────────────────────
const StockReport = () => {
    const yesterday = getYesterday();
    const [fromDate, setFromDate] = useState(yesterday);
    const [toDate, setToDate] = useState(yesterday);
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(false);
    const [notification, setNotification] = useState(null);
    const [expandedCategories, setExpandedCategories] = useState({});
    const abortRef = useRef(null);

    const isSingleDay = fromDate === toDate;

    const dateLabel = isSingleDay
        ? new Date(fromDate + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })
        : (() => {
            const f = new Date(fromDate + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
            const t = new Date(toDate + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
            return `${f} — ${t}`;
        })();

    useEffect(() => {
        if (abortRef.current) abortRef.current.abort();
        const controller = new AbortController();
        abortRef.current = controller;

        const fetch = async () => {
            setLoading(true);
            try {
                const url = isSingleDay
                    ? `/api/reports/daily/${fromDate}`
                    : `/api/reports/daily/${fromDate}/${toDate}`;
                const res = await api.get(url, { signal: controller.signal });
                setData(res.data);

                // Expand all categories by default
                const cats = {};
                (res.data?.items || []).forEach(item => {
                    if (item.category) cats[item.category] = true;
                });
                setExpandedCategories(cats);
            } catch (err) {
                if (err.name !== 'CanceledError' && err.name !== 'AbortError') {
                    setData(null);
                    setNotification({ type: 'error', message: 'Failed to load stock report.' });
                }
            } finally {
                setLoading(false);
            }
        };

        fetch();
        return () => controller.abort();
    }, [fromDate, toDate]);

    const toggleCategory = (name) =>
        setExpandedCategories(prev => ({ ...prev, [name]: !prev[name] }));

    // Group & sort items by category
    const grouped = (() => {
        if (!data?.items) return [];
        const map = {};
        data.items.forEach(item => {
            const cat = item.category || 'Uncategorized';
            if (!map[cat]) map[cat] = { name: cat, display_order: item.category_display_order ?? 999, items: [] };
            map[cat].items.push(item);
        });
        return Object.values(map)
            .sort((a, b) => a.display_order - b.display_order)
            .map(c => ({
                ...c,
                items: c.items
                    .filter(i => parseFloat(i.sold_qty) !== 0 || parseFloat(i.total_sales) !== 0)
                    .sort((a, b) => (a.product_display_order ?? 999) - (b.product_display_order ?? 999))
            }))
            .filter(c => c.items.length > 0);
    })();

    return (
        <div className="space-y-5">
            {notification && (
                <Notification type={notification.type} message={notification.message} onClose={() => setNotification(null)} />
            )}

            {/* Controls */}
            <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-5 print:hidden">
                <div className="flex flex-wrap items-center gap-4">
                    <DateRangePicker
                        fromDate={fromDate}
                        toDate={toDate}
                        maxDate={yesterday}
                        onChange={(f, t) => { setFromDate(f); setToDate(t); }}
                    />
                    <div className="flex items-center gap-2 px-4 py-2 bg-amber-50 border border-amber-200 rounded-full text-amber-800 text-sm font-medium">
                        <Calendar className="w-4 h-4" />
                        {dateLabel}
                    </div>
                    <div className="ml-auto">
                        <button
                            onClick={() => window.print()}
                            className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors font-medium text-sm"
                        >
                            <Printer className="w-4 h-4" />
                            Print Report
                        </button>
                    </div>
                </div>
                <p className="text-xs text-amber-700 mt-3 flex items-center gap-1">
                    <span>⚠</span>
                    Today's date is excluded — data is only valid after all shifts are finalized.
                </p>
            </div>

            {/* Print Header */}
            <div className="hidden print:block print-header">
                <h1 className="text-2xl font-extrabold text-gray-900">Stock Report</h1>
                <p className="text-gray-600 text-sm mt-1">{dateLabel}</p>
            </div>

            {loading ? (
                <div className="flex flex-col items-center justify-center py-16 gap-4">
                    <span className="text-5xl animate-bounce">📦</span>
                    <p className="text-blue-700 font-semibold">Loading stock report…</p>
                </div>
            ) : data && grouped.length > 0 ? (
                <>
                    <SummaryCards
                        totalSales={data.totalAmount}
                        totalProfit={data.totalProfit}
                        subtitle={`${isSingleDay ? '1 day' : `${data.days || ''} days`} · ${data.items?.length || 0} products`}
                        dateLabel={dateLabel}
                    />

                    {/* Stock Table */}
                    <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden print:shadow-none print:rounded-none print-table-container">
                        <div className="overflow-x-auto">
                            <table className="min-w-full text-sm border-collapse">
                                <thead>
                                    <tr>
                                        <th className="px-3 py-2.5 text-left font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border border-gray-300 min-w-[140px]">Product</th>
                                        <th className="px-2 py-2.5 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border border-gray-300">Opening</th>
                                        <th className="px-2 py-2.5 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border border-gray-300">5 AM</th>
                                        <th className="px-2 py-2.5 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border border-gray-300">12 PM</th>
                                        <th className="px-2 py-2.5 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border border-gray-300">3 PM</th>
                                        <th className="px-2 py-2.5 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border border-gray-300">Returns</th>
                                        <th className="px-2 py-2.5 text-center font-bold text-indigo-800 bg-indigo-50 text-xs uppercase tracking-wide border border-gray-300">Total<br />Stock</th>
                                        <th className="px-2 py-2.5 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border border-gray-300">Night<br />Stock</th>
                                        <th className="px-2 py-2.5 text-center font-bold text-green-800 bg-green-50 text-xs uppercase tracking-wide border border-gray-300">Sold<br />Qty</th>
                                        <th className="px-2 py-2.5 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border border-gray-300">Price ₹</th>
                                        <th className="px-2 py-2.5 text-center font-bold text-blue-900 bg-blue-100 text-xs uppercase tracking-wide border border-gray-300">Sales ₹</th>
                                        {data.totalProfit !== undefined && (
                                            <th className="px-2 py-2.5 text-center font-bold text-green-900 bg-green-100 text-xs uppercase tracking-wide border border-gray-300">Profit ₹</th>
                                        )}
                                    </tr>
                                </thead>
                                <tbody>
                                    {grouped.map(cat => {
                                        const catSales = cat.items.reduce((s, i) => s + (parseFloat(i.total_sales) || 0), 0);
                                        const catProfit = data.totalProfit !== undefined
                                            ? cat.items.reduce((s, i) => s + (parseFloat(i.total_profit) || 0), 0)
                                            : null;
                                        const colSpan = 11 + (data.totalProfit !== undefined ? 1 : 0);
                                        const isOpen = expandedCategories[cat.name] !== false;

                                        return (
                                            <React.Fragment key={cat.name}>
                                                <tr
                                                    className="cursor-pointer select-none print:cursor-default"
                                                    onClick={() => toggleCategory(cat.name)}
                                                >
                                                    <td colSpan={colSpan} className="px-3 py-2 bg-gray-100 border border-gray-300">
                                                        <div className="flex items-center justify-between">
                                                            <div className="flex items-center gap-2">
                                                                <span className="print:hidden">
                                                                    {isOpen
                                                                        ? <ChevronDown className="w-4 h-4 text-gray-500" />
                                                                        : <ChevronRight className="w-4 h-4 text-gray-500" />
                                                                    }
                                                                </span>
                                                                <span className="text-sm font-bold text-gray-800 uppercase tracking-wide">{cat.name}</span>
                                                                <span className="text-xs text-gray-500">{cat.items.length} items</span>
                                                            </div>
                                                            <div className="flex items-center gap-4">
                                                                <span className="text-xs font-bold text-blue-700">
                                                                    Sales: ₹{catSales.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                                                                </span>
                                                                {catProfit !== null && (
                                                                    <span className={clsx('text-xs font-bold', catProfit >= 0 ? 'text-green-700' : 'text-red-600')}>
                                                                        Profit: ₹{catProfit.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                                                                    </span>
                                                                )}
                                                            </div>
                                                        </div>
                                                    </td>
                                                </tr>
                                                {isOpen && cat.items.map((item, idx) => (
                                                    <tr key={idx} className="hover:bg-gray-50 print:hover:bg-transparent">
                                                        <td className="px-3 py-2 border border-gray-200">
                                                            <span className="font-medium text-gray-900">{item.productType || item.productName}</span>
                                                            {item.unit && <span className="block text-xs text-gray-400">{item.unit}</span>}
                                                        </td>
                                                        <td className="px-2 py-2 text-center text-sm text-gray-600 bg-amber-50/60 border border-gray-200">
                                                            {item.opening_stock != null ? fmt2(item.opening_stock) : '—'}
                                                        </td>
                                                        <td className="px-2 py-2 text-center text-sm text-gray-700 border border-gray-200">{parseFloat(item.stock_5am) || '—'}</td>
                                                        <td className="px-2 py-2 text-center text-sm text-gray-700 border border-gray-200">{parseFloat(item.stock_12pm) || '—'}</td>
                                                        <td className="px-2 py-2 text-center text-sm text-gray-700 border border-gray-200">{parseFloat(item.stock_3pm) || '—'}</td>
                                                        <td className="px-2 py-2 text-center text-sm text-gray-700 border border-gray-200">{parseFloat(item.route_return) || '—'}</td>
                                                        <td className="px-2 py-2 text-center text-sm font-medium text-indigo-700 bg-indigo-50/40 border border-gray-200">
                                                            {item.total_flow != null ? fmt2(item.total_flow) : '—'}
                                                        </td>
                                                        <td className="px-2 py-2 text-center text-sm text-gray-700 border border-gray-200">{parseFloat(item.night_stock) || '—'}</td>
                                                        <td className={clsx('px-2 py-2 text-center text-sm font-bold border border-gray-200',
                                                            item.sold_qty < 0 ? 'text-red-700 bg-red-50' : 'text-green-700 bg-green-50')}>
                                                            {item.sold_qty != null ? fmt2(item.sold_qty) : '—'}
                                                        </td>
                                                        <td className="px-2 py-2 text-center text-sm text-gray-600 border border-gray-200">
                                                            {item.price != null ? fmt2(item.price) : '—'}
                                                        </td>
                                                        <td className="px-2 py-2 text-center text-sm font-bold text-gray-900 bg-blue-50/40 border border-gray-200">
                                                            ₹{(parseFloat(item.total_sales) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                                                        </td>
                                                        {data.totalProfit !== undefined && (
                                                            <td className={clsx('px-2 py-2 text-center text-sm font-bold border border-gray-200',
                                                                (item.total_profit || 0) >= 0 ? 'text-green-700 bg-green-50' : 'text-red-600 bg-red-50')}>
                                                                ₹{(parseFloat(item.total_profit) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                                                            </td>
                                                        )}
                                                    </tr>
                                                ))}
                                            </React.Fragment>
                                        );
                                    })}

                                    {/* Grand Total Row */}
                                    <tr className="bg-gray-900 text-white font-bold">
                                        <td colSpan={10} className="px-3 py-3 text-right text-sm uppercase tracking-wide border border-gray-700">
                                            Grand Total
                                        </td>
                                        <td className="px-2 py-3 text-center text-sm border border-gray-700 bg-blue-800">
                                            ₹{(data.totalAmount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                                        </td>
                                        {data.totalProfit !== undefined && (
                                            <td className={clsx('px-2 py-3 text-center text-sm border border-gray-700',
                                                data.totalProfit >= 0 ? 'bg-green-800' : 'bg-red-800')}>
                                                ₹{(data.totalProfit || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                                            </td>
                                        )}
                                    </tr>
                                </tbody>
                            </table>
                        </div>
                    </div>
                </>
            ) : !loading && (
                <div className="text-center py-12 bg-white rounded-xl border border-gray-200 border-dashed">
                    <Package className="w-12 h-12 text-gray-300 mx-auto mb-4" />
                    <h3 className="text-lg font-medium text-gray-900">No Data Available</h3>
                    <p className="text-gray-500 mt-2">No inventory entries found for the selected period.</p>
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
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(false);
    const [notification, setNotification] = useState(null);
    const [expandedUsers, setExpandedUsers] = useState({});
    const abortRef = useRef(null);

    const isSingleDay = fromDate === toDate;

    const dateLabel = isSingleDay
        ? new Date(fromDate + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })
        : (() => {
            const f = new Date(fromDate + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
            const t = new Date(toDate + 'T00:00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
            return `${f} — ${t}`;
        })();

    useEffect(() => {
        if (abortRef.current) abortRef.current.abort();
        const controller = new AbortController();
        abortRef.current = controller;

        const fetch = async () => {
            setLoading(true);
            try {
                const res = await api.get(`/api/reports/salespersons/${fromDate}/${toDate}`, { signal: controller.signal });
                setData(res.data);
                // Expand all users by default
                const expanded = {};
                (res.data?.salespersons || []).forEach(u => { expanded[u.userId] = true; });
                setExpandedUsers(expanded);
            } catch (err) {
                if (err.name !== 'CanceledError' && err.name !== 'AbortError') {
                    setData(null);
                    setNotification({ type: 'error', message: 'Failed to load salesperson report.' });
                }
            } finally {
                setLoading(false);
            }
        };

        fetch();
        return () => controller.abort();
    }, [fromDate, toDate]);

    const toggleUser = (id) =>
        setExpandedUsers(prev => ({ ...prev, [id]: !prev[id] }));

    return (
        <div className="space-y-5">
            {notification && (
                <Notification type={notification.type} message={notification.message} onClose={() => setNotification(null)} />
            )}

            {/* Controls */}
            <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-5 print:hidden">
                <div className="flex flex-wrap items-center gap-4">
                    <DateRangePicker
                        fromDate={fromDate}
                        toDate={toDate}
                        maxDate={today}
                        onChange={(f, t) => { setFromDate(f); setToDate(t); }}
                    />
                    <div className="flex items-center gap-2 px-4 py-2 bg-blue-50 border border-blue-200 rounded-full text-blue-800 text-sm font-medium">
                        <Calendar className="w-4 h-4" />
                        {dateLabel}
                    </div>
                    <div className="ml-auto">
                        <button
                            onClick={() => window.print()}
                            className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors font-medium text-sm"
                        >
                            <Printer className="w-4 h-4" />
                            Print Report
                        </button>
                    </div>
                </div>
            </div>

            {/* Print Header */}
            <div className="hidden print:block print-header">
                <h1 className="text-2xl font-extrabold text-gray-900">Salesperson Report</h1>
                <p className="text-gray-600 text-sm mt-1">{dateLabel}</p>
            </div>

            {loading ? (
                <div className="flex flex-col items-center justify-center py-16 gap-4">
                    <span className="text-5xl animate-bounce">👤</span>
                    <p className="text-blue-700 font-semibold">Loading salesperson report…</p>
                </div>
            ) : data && data.salespersons?.length > 0 ? (
                <>
                    <SummaryCards
                        totalSales={data.grandTotalSales}
                        totalProfit={data.grandTotalProfit}
                        subtitle={`${data.salespersons.length} salesperson${data.salespersons.length !== 1 ? 's' : ''} · ${isSingleDay ? '1 day' : `${data.days || ''} days`}`}
                        dateLabel={dateLabel}
                    />

                    {/* Quick summary table */}
                    <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden print:shadow-none print:rounded-none print-table-container">
                        <div className="px-5 py-3 bg-gray-50 border-b border-gray-200 flex items-center gap-2">
                            <Users className="w-4 h-4 text-gray-500" />
                            <h3 className="text-sm font-bold text-gray-700 uppercase tracking-wide">Summary by Salesperson</h3>
                        </div>
                        <div className="overflow-x-auto">
                            <table className="min-w-full text-sm border-collapse">
                                <thead>
                                    <tr>
                                        <th className="px-4 py-2.5 text-left font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border border-gray-300">Salesperson</th>
                                        <th className="px-3 py-2.5 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border border-gray-300">Shift</th>
                                        <th className="px-3 py-2.5 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border border-gray-300">Products Sold</th>
                                        <th className="px-3 py-2.5 text-center font-bold text-blue-900 bg-blue-100 text-xs uppercase tracking-wide border border-gray-300">Total Sales ₹</th>
                                        <th className="px-3 py-2.5 text-center font-bold text-green-900 bg-green-100 text-xs uppercase tracking-wide border border-gray-300">Total Profit ₹</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {data.salespersons.map(sp => (
                                        <tr
                                            key={sp.userId}
                                            className="hover:bg-gray-50 print:hover:bg-transparent cursor-pointer print:cursor-default"
                                            onClick={() => toggleUser(sp.userId)}
                                        >
                                            <td className="px-4 py-2.5 border border-gray-200">
                                                <div className="flex items-center gap-2">
                                                    <span className="print:hidden">
                                                        {expandedUsers[sp.userId]
                                                            ? <ChevronDown className="w-4 h-4 text-gray-400" />
                                                            : <ChevronRight className="w-4 h-4 text-gray-400" />
                                                        }
                                                    </span>
                                                    <div className="w-8 h-8 rounded-full bg-blue-100 flex items-center justify-center text-blue-700 font-bold text-sm shrink-0 print:hidden">
                                                        {sp.username.charAt(0).toUpperCase()}
                                                    </div>
                                                    <span className="font-semibold text-gray-900">{sp.username}</span>
                                                </div>
                                            </td>
                                            <td className="px-3 py-2.5 text-center border border-gray-200">
                                                <span className="px-2 py-1 bg-gray-100 rounded-full text-xs text-gray-600 font-medium">
                                                    {sp.shift || '—'}
                                                </span>
                                            </td>
                                            <td className="px-3 py-2.5 text-center border border-gray-200 text-gray-700 font-medium">
                                                {sp.products.length}
                                            </td>
                                            <td className="px-3 py-2.5 text-center border border-gray-200 font-bold text-blue-700 bg-blue-50/40">
                                                {currency(sp.totalSales)}
                                            </td>
                                            <td className={clsx('px-3 py-2.5 text-center border border-gray-200 font-bold',
                                                sp.totalProfit >= 0 ? 'text-green-700 bg-green-50/40' : 'text-red-600 bg-red-50/40')}>
                                                {currency(sp.totalProfit)}
                                            </td>
                                        </tr>
                                    ))}

                                    {/* Grand Total */}
                                    <tr className="bg-gray-900 text-white font-bold">
                                        <td colSpan={3} className="px-4 py-3 text-right text-sm uppercase tracking-wide border border-gray-700">Grand Total</td>
                                        <td className="px-3 py-3 text-center text-sm border border-gray-700 bg-blue-800">{currency(data.grandTotalSales)}</td>
                                        <td className={clsx('px-3 py-3 text-center text-sm border border-gray-700', data.grandTotalProfit >= 0 ? 'bg-green-800' : 'bg-red-800')}>
                                            {currency(data.grandTotalProfit)}
                                        </td>
                                    </tr>
                                </tbody>
                            </table>
                        </div>
                    </div>

                    {/* Detailed breakdown per salesperson */}
                    {data.salespersons.map(sp => (
                        expandedUsers[sp.userId] && sp.products.length > 0 && (
                            <div key={sp.userId} className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden print:shadow-none print:rounded-none print-table-container">
                                <div className="px-5 py-3 bg-blue-50 border-b border-blue-100 flex items-center justify-between">
                                    <div className="flex items-center gap-3">
                                        <div className="w-8 h-8 rounded-full bg-blue-200 flex items-center justify-center text-blue-800 font-bold text-sm print:hidden">
                                            {sp.username.charAt(0).toUpperCase()}
                                        </div>
                                        <div>
                                            <span className="font-bold text-blue-900">{sp.username}</span>
                                            {sp.shift && <span className="ml-2 text-xs text-blue-600">({sp.shift})</span>}
                                        </div>
                                    </div>
                                    <div className="flex gap-4 text-sm">
                                        <span className="font-bold text-blue-700">Sales: {currency(sp.totalSales)}</span>
                                        <span className={clsx('font-bold', sp.totalProfit >= 0 ? 'text-green-700' : 'text-red-600')}>
                                            Profit: {currency(sp.totalProfit)}
                                        </span>
                                    </div>
                                </div>
                                <div className="overflow-x-auto">
                                    <table className="min-w-full text-sm border-collapse">
                                        <thead>
                                            <tr>
                                                <th className="px-3 py-2 text-left font-bold text-gray-700 bg-gray-50 text-xs uppercase tracking-wide border border-gray-300">Product</th>
                                                <th className="px-3 py-2 text-center font-bold text-gray-700 bg-gray-50 text-xs uppercase tracking-wide border border-gray-300">Category</th>
                                                <th className="px-3 py-2 text-center font-bold text-green-800 bg-green-50 text-xs uppercase tracking-wide border border-gray-300">Qty Sold</th>
                                                <th className="px-3 py-2 text-center font-bold text-gray-700 bg-gray-50 text-xs uppercase tracking-wide border border-gray-300">Price ₹</th>
                                                <th className="px-3 py-2 text-center font-bold text-blue-900 bg-blue-100 text-xs uppercase tracking-wide border border-gray-300">Sales ₹</th>
                                                <th className="px-3 py-2 text-center font-bold text-green-900 bg-green-100 text-xs uppercase tracking-wide border border-gray-300">Profit ₹</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {sp.products.map((p, idx) => (
                                                <tr key={idx} className="hover:bg-gray-50 print:hover:bg-transparent">
                                                    <td className="px-3 py-2 border border-gray-200">
                                                        <span className="font-medium text-gray-900">{p.productName}</span>
                                                        {p.unit && <span className="block text-xs text-gray-400">{p.unit}</span>}
                                                    </td>
                                                    <td className="px-3 py-2 text-center border border-gray-200">
                                                        <span className="px-2 py-0.5 bg-gray-100 rounded-full text-xs text-gray-600">{p.category}</span>
                                                    </td>
                                                    <td className={clsx('px-3 py-2 text-center font-bold border border-gray-200',
                                                        p.sold_qty < 0 ? 'text-red-700 bg-red-50' : 'text-green-700 bg-green-50')}>
                                                        {fmt2(p.sold_qty)}
                                                        {p.unit && <span className="text-xs font-normal ml-1 text-gray-500">{p.unit}</span>}
                                                    </td>
                                                    <td className="px-3 py-2 text-center text-gray-600 border border-gray-200">{fmt2(p.price)}</td>
                                                    <td className="px-3 py-2 text-center font-bold text-gray-900 bg-blue-50/30 border border-gray-200">
                                                        ₹{(parseFloat(p.total_sales) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                                                    </td>
                                                    <td className={clsx('px-3 py-2 text-center font-bold border border-gray-200',
                                                        (p.total_profit || 0) >= 0 ? 'text-green-700 bg-green-50/30' : 'text-red-600 bg-red-50/30')}>
                                                        ₹{(parseFloat(p.total_profit) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                                                    </td>
                                                </tr>
                                            ))}
                                            {/* Subtotal */}
                                            <tr className="bg-blue-900 text-white font-bold">
                                                <td colSpan={4} className="px-3 py-2.5 text-right text-xs uppercase tracking-wide border border-blue-800">Subtotal</td>
                                                <td className="px-3 py-2.5 text-center text-xs border border-blue-800 bg-blue-700">{currency(sp.totalSales)}</td>
                                                <td className={clsx('px-3 py-2.5 text-center text-xs border border-blue-800', sp.totalProfit >= 0 ? 'bg-green-700' : 'bg-red-700')}>
                                                    {currency(sp.totalProfit)}
                                                </td>
                                            </tr>
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        )
                    ))}
                </>
            ) : !loading && (
                <div className="text-center py-12 bg-white rounded-xl border border-gray-200 border-dashed">
                    <Users className="w-12 h-12 text-gray-300 mx-auto mb-4" />
                    <h3 className="text-lg font-medium text-gray-900">No Data Available</h3>
                    <p className="text-gray-500 mt-2">No sales records found for the selected period.</p>
                </div>
            )}
        </div>
    );
};

// ─── Main Reports Page ────────────────────────────────────────────────────────
const TABS = [
    { id: 'stock', label: 'Stock Report', icon: BarChart3, description: 'Total stock received, sold & money made' },
    { id: 'salesperson', label: 'Salesperson Report', icon: Users, description: 'Individual salesperson sales & earnings' }
];

const Reports = () => {
    const [activeTab, setActiveTab] = useState('stock');

    return (
        <div className="space-y-6">
            {/* Page Header */}
            <div className="bg-gradient-to-r from-blue-600 to-indigo-700 rounded-xl shadow-md p-6 text-white print:hidden">
                <div className="flex items-center gap-3 mb-1">
                    <FileText className="w-7 h-7 text-blue-200" />
                    <h1 className="text-2xl font-extrabold">Reports</h1>
                </div>
                <p className="text-blue-200 text-sm">Generate and print sales reports for any date range</p>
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
                                    'flex items-center gap-4 p-4 rounded-xl border-2 text-left transition-all',
                                    active
                                        ? 'border-blue-500 bg-blue-50 shadow-md'
                                        : 'border-gray-200 bg-white hover:border-blue-300 hover:bg-blue-50/50'
                                )}
                            >
                                <div className={clsx(
                                    'w-10 h-10 rounded-xl flex items-center justify-center shrink-0',
                                    active ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-500'
                                )}>
                                    <Icon className="w-5 h-5" />
                                </div>
                                <div>
                                    <p className={clsx('font-bold text-sm', active ? 'text-blue-800' : 'text-gray-700')}>{tab.label}</p>
                                    <p className="text-xs text-gray-500 mt-0.5">{tab.description}</p>
                                </div>
                                {active && (
                                    <div className="ml-auto">
                                        <div className="w-2 h-2 rounded-full bg-blue-500"></div>
                                    </div>
                                )}
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Active Report */}
            {activeTab === 'stock' ? <StockReport /> : <SalespersonReport />}
        </div>
    );
};

export default Reports;
