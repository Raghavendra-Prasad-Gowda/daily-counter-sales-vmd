import React, { useState, useEffect, useCallback } from 'react';
import api from '../api/axios';
import clsx from 'clsx';
import {
    Calendar, CheckCircle, Clock, AlertCircle, IndianRupee, TrendingUp,
    Users, User, ChevronDown, ChevronRight, ChevronsDown, ChevronsUp,
    CalendarRange
} from 'lucide-react';
import { getIndiaDate } from '../utils/dateUtils';

const fmt = (val) => {
    if (val === null || val === undefined) return '—';
    const n = parseFloat(val);
    return isNaN(n) ? '—' : n.toFixed(2);
};

const currency = (val) =>
    (parseFloat(val) || 0).toLocaleString('en-IN', { style: 'currency', currency: 'INR' });

// "05:00" → "5AM", "12:00" → "12PM", "15:00" → "3PM"
const formatShiftTime = (loginTime) => {
    if (!loginTime) return '';
    const [h] = loginTime.split(':').map(Number);
    if (h === 0) return '12AM';
    if (h < 12) return `${h}AM`;
    if (h === 12) return '12PM';
    return `${h - 12}PM`;
};

// Generate every date string between start and end inclusive (max 31)
const getDateRange = (start, end) => {
    const dates = [];
    let d = new Date(start + 'T00:00:00');
    const e = new Date(end + 'T00:00:00');
    while (d <= e && dates.length < 32) {
        dates.push(d.toISOString().split('T')[0]);
        d.setDate(d.getDate() + 1);
    }
    return dates;
};

const SalespersonBreakdown = () => {
    const [dateMode, setDateMode] = useState('single'); // 'single' | 'range'
    const [selectedDate, setSelectedDate] = useState(getIndiaDate());
    const [rangeStart, setRangeStart] = useState(getIndiaDate());
    const [rangeEnd, setRangeEnd] = useState(getIndiaDate());

    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);

    // Single-day state
    const [shiftMeta, setShiftMeta] = useState([]);
    const [products, setProducts] = useState([]);

    // Range state — aggregated product list
    const [rangeProducts, setRangeProducts] = useState([]);

    // Salesperson filter
    const [users, setUsers] = useState([]);
    const [selectedUserId, setSelectedUserId] = useState('');

    // Collapsible categories — shared
    const [collapsedCategories, setCollapsedCategories] = useState({});

    useEffect(() => {
        api.get('/api/users')
            .then(res => setUsers((res.data || []).filter(u => u.role !== 'admin')))
            .catch(() => setUsers([]));
    }, []);

    // ── Single-day fetch ────────────────────────────────────────────────────
    const fetchSingleDay = useCallback(async (date, userId) => {
        setLoading(true);
        setError(null);
        try {
            const params = userId ? `?userId=${userId}` : '';
            const res = await api.get(`/api/inventory/daily/${date}/aggregate${params}`);
            setShiftMeta(res.data.shifts || []);
            setProducts(res.data.products || []);
            setRangeProducts([]);
        } catch (err) {
            setError(err.response?.data?.message || 'Failed to load data.');
            setShiftMeta([]); setProducts([]);
        } finally {
            setLoading(false);
        }
    }, []);

    // ── Date-range fetch — aggregate across all days ───────────────────────
    const fetchRange = useCallback(async (start, end, userId) => {
        if (start > end) { setError('Start date must be before end date.'); return; }
        setLoading(true);
        setError(null);
        try {
            const dates = getDateRange(start, end);
            const params = userId ? `?userId=${userId}` : '';
            const dayResults = await Promise.all(
                dates.map(date =>
                    api.get(`/api/inventory/daily/${date}/aggregate${params}`)
                        .then(r => r.data)
                        .catch(() => ({ products: [], shifts: [] }))
                )
            );

            // Aggregate product totals across all days
            const productMap = {};
            dayResults.forEach(dayData => {
                (dayData.products || []).forEach(p => {
                    if (!productMap[p.product_id]) {
                        productMap[p.product_id] = {
                            ...p,
                            total_sales: 0,
                            total_profit: 0,
                            total_sold: 0,
                            total_intake: 0,
                        };
                    }
                    productMap[p.product_id].total_sales += parseFloat(p.total_sales) || 0;
                    productMap[p.product_id].total_profit += parseFloat(p.total_profit) || 0;
                    productMap[p.product_id].total_sold += parseFloat(p.total_sold) || 0;
                    productMap[p.product_id].total_intake += parseFloat(p.total_intake) || 0;
                });
            });

            const sorted = Object.values(productMap)
                .sort((a, b) => (a.category_order ?? 999) - (b.category_order ?? 999) || a.product_name.localeCompare(b.product_name));
            setRangeProducts(sorted);
            setShiftMeta([]); setProducts([]);
        } catch (err) {
            setError('Failed to load date range data.');
            setRangeProducts([]);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        if (dateMode === 'single') {
            setRangeProducts([]);
            fetchSingleDay(selectedDate, selectedUserId);
        } else {
            setShiftMeta([]); setProducts([]);
            fetchRange(rangeStart, rangeEnd, selectedUserId);
        }
    }, [dateMode, selectedDate, rangeStart, rangeEnd, selectedUserId, fetchSingleDay, fetchRange]);

    // Init collapse state when product list changes
    const activeProducts = dateMode === 'single' ? products : rangeProducts;
    useEffect(() => {
        if (activeProducts.length > 0) {
            const cats = [...new Set(activeProducts.map(p => p.category || 'Uncategorised'))];
            setCollapsedCategories(prev => {
                if (Object.keys(prev).length > 0) return prev;
                const init = {};
                cats.forEach((cat, i) => { init[cat] = i !== 0; });
                return init;
            });
        }
    }, [activeProducts]);

    const toggleCategory = (cat) =>
        setCollapsedCategories(prev => ({ ...prev, [cat]: !prev[cat] }));
    const expandAll = () =>
        setCollapsedCategories(prev => Object.fromEntries(Object.keys(prev).map(k => [k, false])));
    const collapseAll = () =>
        setCollapsedCategories(prev => Object.fromEntries(Object.keys(prev).map(k => [k, true])));

    // Filter shifts: hide shifts with no data for the selected salesperson
    const visibleShiftEntries = shiftMeta
        .map((s, i) => [s, i])
        .filter(([s]) => !selectedUserId || (s.user_names && s.user_names.length > 0));

    // Grand totals (single-day, visible shifts only)
    const totalSales = products.reduce((sum, p) =>
        sum + visibleShiftEntries.reduce((acc, [, si]) => {
            const sd = p.shifts?.[si];
            return acc + (parseFloat(sd?.sold_qty) || 0) * (parseFloat(p.selling_price) || 0);
        }, 0), 0);

    const totalProfit = products.reduce((sum, p) => {
        const margin = (parseFloat(p.selling_price) || 0) - (parseFloat(p.purchase_price) || 0);
        return sum + visibleShiftEntries.reduce((acc, [, si]) => {
            const sd = p.shifts?.[si];
            return acc + (parseFloat(sd?.sold_qty) || 0) * margin;
        }, 0);
    }, 0);

    // Range totals
    const rangeTotalSales = rangeProducts.reduce((s, p) => s + (parseFloat(p.total_sales) || 0), 0);
    const rangeTotalProfit = rangeProducts.reduce((s, p) => s + (parseFloat(p.total_profit) || 0), 0);

    // Group products by category
    const categor = (prods) => {
        const acc = {};
        prods.forEach(p => {
            const cat = p.category || 'Uncategorised';
            if (!acc[cat]) acc[cat] = { products: [], order: p.category_order ?? 999 };
            acc[cat].products.push(p);
        });
        return Object.entries(acc).sort((a, b) => a[1].order - b[1].order);
    };

    const selectedUserName = selectedUserId
        ? users.find(u => String(u.id) === String(selectedUserId))?.username || 'Selected User'
        : null;

    const hasData = (dateMode === 'single')
        ? products.length > 0 && visibleShiftEntries.length > 0
        : rangeProducts.length > 0;

    const displayLabel = dateMode === 'single'
        ? new Date(selectedDate + 'T00:00:00').toLocaleDateString(undefined, {
            weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
        })
        : `${new Date(rangeStart + 'T00:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })} – ${new Date(rangeEnd + 'T00:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`;

    // ── Render ──────────────────────────────────────────────────────────────
    return (
        <div className="space-y-6">
            {/* ── Page header ─────────────────────────────────────────────── */}
            <div className="bg-slate-50/80 backdrop-blur-sm rounded-xl shadow-sm border border-slate-200 p-6 flex flex-col items-center gap-2">
                <h2 className="text-3xl font-extrabold text-gray-900">Sales Breakdown by Shift</h2>
                <p className="text-sm text-gray-500">Per-shift detail showing each salesperson's contribution</p>
            </div>

            {/* ── Filters ─────────────────────────────────────────────────── */}
            <div className="bg-slate-50/80 backdrop-blur-sm rounded-xl shadow-sm border border-slate-200 p-5 flex flex-col gap-4">

                {/* Date mode toggle */}
                <div className="flex items-center gap-2">
                    <button
                        onClick={() => setDateMode('single')}
                        className={clsx(
                            'flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold border transition-colors',
                            dateMode === 'single'
                                ? 'bg-blue-600 text-white border-blue-600 shadow'
                                : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                        )}
                    >
                        <Calendar className="w-4 h-4" /> Single Day
                    </button>
                    <button
                        onClick={() => setDateMode('range')}
                        className={clsx(
                            'flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold border transition-colors',
                            dateMode === 'range'
                                ? 'bg-blue-600 text-white border-blue-600 shadow'
                                : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                        )}
                    >
                        <CalendarRange className="w-4 h-4" /> Date Range
                    </button>
                </div>

                <div className="flex flex-col md:flex-row md:items-center gap-4 w-full flex-wrap">
                    {/* Date picker(s) */}
                    {dateMode === 'single' ? (
                        <div className="flex items-center gap-3">
                            <Calendar className="w-4 h-4 text-gray-400" />
                            <span className="text-sm font-medium text-gray-600">Date:</span>
                            <div className="flex items-center bg-white px-3 py-2 rounded-lg border border-gray-200 shadow-sm">
                                <input type="date" value={selectedDate}
                                    onChange={e => setSelectedDate(e.target.value)}
                                    className="outline-none text-gray-700 font-medium" />
                            </div>
                        </div>
                    ) : (
                        <div className="flex items-center gap-3 flex-wrap">
                            <CalendarRange className="w-4 h-4 text-gray-400" />
                            <span className="text-sm font-medium text-gray-600">From:</span>
                            <div className="flex items-center bg-white px-3 py-2 rounded-lg border border-gray-200 shadow-sm">
                                <input type="date" value={rangeStart}
                                    onChange={e => setRangeStart(e.target.value)}
                                    className="outline-none text-gray-700 font-medium" />
                            </div>
                            <span className="text-sm font-medium text-gray-600">To:</span>
                            <div className="flex items-center bg-white px-3 py-2 rounded-lg border border-gray-200 shadow-sm">
                                <input type="date" value={rangeEnd}
                                    onChange={e => setRangeEnd(e.target.value)}
                                    className="outline-none text-gray-700 font-medium" />
                            </div>
                        </div>
                    )}

                    {/* Salesperson selector */}
                    <div className="flex items-center gap-3">
                        <User className="w-4 h-4 text-gray-400" />
                        <span className="text-sm font-medium text-gray-600">Salesperson:</span>
                        <div className="flex items-center bg-white px-3 py-2 rounded-lg border border-gray-200 shadow-sm">
                            <select value={selectedUserId} onChange={e => setSelectedUserId(e.target.value)}
                                className="outline-none text-gray-700 font-medium pr-2 bg-transparent">
                                <option value="">All Salespersons</option>
                                {users.map(u => (
                                    <option key={u.id} value={u.id}>{u.username}</option>
                                ))}
                            </select>
                        </div>
                    </div>

                    {/* Active filter badge */}
                    <div className="flex items-center gap-2 p-1.5 bg-blue-50/80 rounded-full px-4 border border-blue-100">
                        <span className="text-sm font-medium text-blue-600">
                            {selectedUserName ? `${selectedUserName} •` : 'All •'}
                        </span>
                        <span className="text-sm font-bold text-blue-800">{displayLabel}</span>
                    </div>
                </div>
            </div>

            {/* ── Loading / error / empty ──────────────────────────────────── */}
            {loading && (
                <div className="flex flex-col items-center justify-center py-20 gap-4 bg-white rounded-2xl border border-gray-200 shadow-md">
                    <span className="text-5xl animate-bounce">🥛</span>
                    <p className="text-blue-700 font-semibold tracking-wide">Loading…</p>
                </div>
            )}
            {!loading && error && (
                <div className="flex items-center gap-2 p-6 text-red-600 bg-white rounded-2xl border border-gray-200 shadow-md">
                    <AlertCircle className="w-5 h-5" /><span>{error}</span>
                </div>
            )}
            {!loading && !error && !hasData && (
                <div className="flex flex-col items-center justify-center py-20 text-gray-400 bg-white rounded-2xl border border-gray-200 shadow-md">
                    <AlertCircle className="w-10 h-10 mb-2" />
                    <p className="text-lg font-medium">No inventory data for this selection.</p>
                </div>
            )}

            {/* ── Content ──────────────────────────────────────────────────── */}
            {!loading && !error && hasData && (
                <div className="space-y-6">

                    {/* ── Grand total summary card — always at top ─────────── */}
                    <div className="bg-gray-800 rounded-2xl p-6 text-white">
                        <h3 className="text-base font-bold mb-4 uppercase tracking-wide">
                            {selectedUserName ? `${selectedUserName} — ` : ''}{dateMode === 'range' ? 'Range' : 'Day'} Grand Total
                        </h3>
                        <div className="flex flex-wrap gap-4">
                            {dateMode === 'single' && visibleShiftEntries.map(([shift, shiftIdx]) => {
                                let shiftSales = 0;
                                products.forEach(p => {
                                    const sd = p.shifts?.[shiftIdx];
                                    shiftSales += (parseFloat(sd?.sold_qty) || 0) * (parseFloat(p.selling_price) || 0);
                                });
                                return (
                                    <div key={shift.shift_id} className="bg-white/10 rounded-xl px-5 py-3 min-w-[150px]">
                                        <p className="text-sm text-gray-300 font-medium">{shift.shift_name}</p>
                                        <p className="text-xs text-gray-400 mb-1">{shift.user_names?.join(', ') || '—'}</p>
                                        <p className="text-xl font-bold">{currency(shiftSales)}</p>
                                    </div>
                                );
                            })}
                            <div className="bg-yellow-600 rounded-xl px-5 py-3 min-w-[150px]">
                                <p className="text-sm text-yellow-100 font-medium">Total Sales</p>
                                <p className="text-xl font-bold">{currency(dateMode === 'single' ? totalSales : rangeTotalSales)}</p>
                            </div>
                            <div className="bg-green-700 rounded-xl px-5 py-3 min-w-[150px]">
                                <p className="text-sm text-green-100 font-medium">Total Profit</p>
                                <p className="text-xl font-bold">{currency(dateMode === 'single' ? totalProfit : rangeTotalProfit)}</p>
                            </div>
                        </div>
                    </div>

                    {/* Expand / Collapse toolbar */}
                    <div className="flex gap-2">
                        <button onClick={expandAll}
                            className="flex items-center gap-2 px-4 py-2 bg-white text-gray-700 hover:bg-gray-100 rounded-lg text-sm font-medium border border-gray-200 shadow-sm">
                            <ChevronsDown className="w-4 h-4" /> Expand All
                        </button>
                        <button onClick={collapseAll}
                            className="flex items-center gap-2 px-4 py-2 bg-white text-gray-700 hover:bg-gray-100 rounded-lg text-sm font-medium border border-gray-200 shadow-sm">
                            <ChevronsUp className="w-4 h-4" /> Collapse All
                        </button>
                    </div>

                    {/* ── SINGLE-DAY: per-shift collapsible tables ─────────── */}
                    {dateMode === 'single' && visibleShiftEntries.map(([shift, shiftIdx]) => {
                        const timeLabel = formatShiftTime(shift.login_time);
                        const colCount = 9 + (shift.has_route_return ? 1 : 0);

                        const sortedCats = categor(products);

                        let shiftSales = 0, shiftProfit = 0;
                        products.forEach(p => {
                            const sd = p.shifts?.[shiftIdx];
                            const qty = parseFloat(sd?.sold_qty) || 0;
                            shiftSales += qty * (parseFloat(p.selling_price) || 0);
                            shiftProfit += qty * ((parseFloat(p.selling_price) || 0) - (parseFloat(p.purchase_price) || 0));
                        });

                        return (
                            <div key={shift.shift_id} className="bg-white rounded-2xl border border-gray-200 shadow-md overflow-hidden">
                                {/* Shift header */}
                                <div className={clsx(
                                    'px-5 py-4 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3',
                                    shift.is_finalized ? 'bg-green-700' : 'bg-amber-600'
                                )}>
                                    <div className="flex items-center gap-3">
                                        <div className="w-10 h-10 rounded-full flex items-center justify-center shrink-0 bg-white/20">
                                            {shift.is_finalized
                                                ? <CheckCircle className="w-5 h-5 text-white" />
                                                : <Clock className="w-5 h-5 text-white" />}
                                        </div>
                                        <div>
                                            <h3 className="text-white font-bold text-lg">
                                                {shift.shift_name}
                                                <span className="ml-2 text-sm font-normal opacity-80">({shift.login_time})</span>
                                            </h3>
                                            {shift.user_names?.length > 0 && (
                                                <p className="text-white/80 text-sm flex items-center gap-1">
                                                    <Users className="w-3.5 h-3.5" />{shift.user_names.join(', ')}
                                                </p>
                                            )}
                                        </div>
                                    </div>
                                    {/* Badges: Sales, Profit, status */}
                                    <div className="flex flex-wrap items-center gap-2">
                                        <div className="bg-white/20 rounded-xl px-4 py-2 text-center">
                                            <p className="text-white/70 text-xs font-medium">Sales</p>
                                            <p className="text-white font-bold text-base">{currency(shiftSales)}</p>
                                        </div>
                                        <div className="bg-white/20 rounded-xl px-4 py-2 text-center">
                                            <p className="text-white/70 text-xs font-medium">Profit</p>
                                            <p className="text-white font-bold text-base">{currency(shiftProfit)}</p>
                                        </div>
                                        {shift.is_finalized ? (
                                            <span className="bg-white/20 text-white text-xs font-semibold px-3 py-1.5 rounded-full">
                                                ✓ Finalized by {shift.finalized_by || 'system'}
                                            </span>
                                        ) : (
                                            <span className="bg-white/20 text-white text-xs font-semibold px-3 py-1.5 rounded-full">
                                                ⏳ Pending
                                            </span>
                                        )}
                                    </div>
                                </div>

                                {/* Table — same column order as InventoryForm */}
                                <div className="overflow-x-auto overflow-y-auto max-h-[60vh]">
                                    <table className="min-w-full text-sm border-separate border-spacing-0">
                                        <thead className="sticky top-0 z-10">
                                            <tr>
                                                <th className="px-2 py-2 text-center font-bold text-blue-800 bg-blue-50 w-36 text-xs uppercase tracking-wide sticky left-0 z-30 border-b-2 border-r border-blue-200">
                                                    Product
                                                </th>
                                                <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">
                                                    Opening<br />Stock
                                                </th>
                                                <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">
                                                    {timeLabel ? `${timeLabel} Stock` : 'Stock'}<br />Received
                                                </th>
                                                {shift.has_route_return && (
                                                    <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">
                                                        Returns
                                                    </th>
                                                )}
                                                <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">
                                                    Total
                                                </th>
                                                <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">
                                                    {shift.is_last_shift
                                                        ? <>Night<br />Stock</>
                                                        : <>{timeLabel ? `${timeLabel} Stock` : 'Stock'}<br />Remaining</>
                                                    }
                                                </th>
                                                <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">
                                                    Sold<br />Qty
                                                </th>
                                                <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">
                                                    Price<br />(₹)
                                                </th>
                                                <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 w-24 text-xs uppercase tracking-wide border-b-2 border-blue-200">
                                                    Sales<br />(₹)
                                                </th>
                                            </tr>
                                        </thead>
                                        <tbody className="bg-white">
                                            {sortedCats.map(([catName, catData]) => {
                                                const isCollapsed = collapsedCategories[catName];
                                                let catSales = 0;
                                                catData.products.forEach(p => {
                                                    const sd = p.shifts?.[shiftIdx];
                                                    catSales += (parseFloat(sd?.sold_qty) || 0) * (parseFloat(p.selling_price) || 0);
                                                });

                                                return (
                                                    <React.Fragment key={catName}>
                                                        {/* Category header — clickable */}
                                                        <tr className="bg-gray-100 hover:bg-gray-200">
                                                            <td colSpan={colCount}
                                                                className="px-4 py-3 text-sm font-bold text-gray-800 uppercase tracking-wide sticky left-0 border-l-4 border-blue-500 bg-gray-100 hover:bg-gray-200 border-b border-gray-200">
                                                                <div className="flex items-center justify-between">
                                                                    <div className="flex items-center gap-2">
                                                                        <button onClick={() => toggleCategory(catName)} className="p-1">
                                                                            {isCollapsed
                                                                                ? <ChevronRight className="w-5 h-5 text-blue-600" />
                                                                                : <ChevronDown className="w-5 h-5 text-blue-600" />}
                                                                        </button>
                                                                        <span>{catName}</span>
                                                                        <span className="text-xs bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full font-normal normal-case ml-1">
                                                                            {catData.products.length} items
                                                                        </span>
                                                                    </div>
                                                                    <span className="text-xs bg-yellow-100 text-yellow-800 px-3 py-1 rounded-full font-semibold normal-case">
                                                                        {currency(catSales)}
                                                                    </span>
                                                                </div>
                                                            </td>
                                                        </tr>

                                                        {/* Product rows */}
                                                        {!isCollapsed && catData.products.map(product => {
                                                            const sd = product.shifts?.[shiftIdx];
                                                            const soldQty = parseFloat(sd?.sold_qty) || 0;
                                                            const rowSales = soldQty * (parseFloat(product.selling_price) || 0);

                                                            return (
                                                                <tr key={`${shiftIdx}-${product.product_id}`} className="hover:bg-gray-50">
                                                                    <td className="px-2 py-2 text-sm font-medium text-gray-900 sticky left-0 bg-white z-[1] border-b border-gray-200 text-center">
                                                                        <span className="block">{product.product_name}</span>
                                                                        {product.unit && (
                                                                            <span className="block text-xs text-gray-500">{product.unit}</span>
                                                                        )}
                                                                    </td>
                                                                    <td className="px-4 py-2 text-center text-sm font-bold text-teal-700 bg-teal-50 border-b border-gray-200">
                                                                        {fmt(sd?.opening)}
                                                                    </td>
                                                                    <td className="px-4 py-2 text-center text-sm text-gray-700 border-b border-gray-200">
                                                                        {fmt(sd?.intake)}
                                                                    </td>
                                                                    {shift.has_route_return && (
                                                                        <td className="px-4 py-2 text-center text-sm text-gray-700 border-b border-gray-200">
                                                                            {fmt(sd?.route_return)}
                                                                        </td>
                                                                    )}
                                                                    <td className="px-4 py-2 text-center text-sm font-bold text-blue-600 bg-blue-50 border-b border-gray-200">
                                                                        {fmt(sd?.total_flow)}
                                                                    </td>
                                                                    <td className="px-4 py-2 text-center text-sm text-gray-600 border-b border-gray-200">
                                                                        {fmt(sd?.night_stock)}
                                                                    </td>
                                                                    <td className={clsx(
                                                                        'px-4 py-2 text-center text-sm font-bold bg-orange-50 border-b border-gray-200',
                                                                        soldQty < 0 ? 'text-red-600' : 'text-orange-700'
                                                                    )}>
                                                                        {fmt(sd?.sold_qty)}
                                                                    </td>
                                                                    <td className="px-4 py-2 text-center text-sm font-bold text-gray-700 bg-purple-50 border-b border-gray-200">
                                                                        {fmt(product.selling_price)}
                                                                    </td>
                                                                    <td className="px-4 py-2 text-center text-sm font-bold text-gray-900 bg-yellow-50 border-b border-gray-200 whitespace-nowrap">
                                                                        {currency(rowSales)}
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
                        );
                    })}

                    {/* ── DATE RANGE: aggregated product table ─────────────── */}
                    {dateMode === 'range' && (() => {
                        const sortedCats = categor(rangeProducts);
                        const colCount = 6;

                        return (
                            <div className="bg-white rounded-2xl border border-gray-200 shadow-md overflow-hidden">
                                <div className="px-5 py-4 bg-blue-700 flex items-center justify-between">
                                    <div>
                                        <h3 className="text-white font-bold text-lg">Aggregated Summary</h3>
                                        <p className="text-white/70 text-sm">{displayLabel}</p>
                                    </div>
                                    <div className="flex gap-3">
                                        <div className="bg-white/20 rounded-xl px-4 py-2 text-center">
                                            <p className="text-white/70 text-xs">Sales</p>
                                            <p className="text-white font-bold">{currency(rangeTotalSales)}</p>
                                        </div>
                                        <div className="bg-white/20 rounded-xl px-4 py-2 text-center">
                                            <p className="text-white/70 text-xs">Profit</p>
                                            <p className="text-white font-bold">{currency(rangeTotalProfit)}</p>
                                        </div>
                                    </div>
                                </div>

                                <div className="overflow-x-auto overflow-y-auto max-h-[70vh]">
                                    <table className="min-w-full text-sm border-separate border-spacing-0">
                                        <thead className="sticky top-0 z-10">
                                            <tr>
                                                <th className="px-2 py-2 text-center font-bold text-blue-800 bg-blue-50 w-40 text-xs uppercase tracking-wide sticky left-0 z-30 border-b-2 border-r border-blue-200">
                                                    Product
                                                </th>
                                                <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">
                                                    Total<br />Intake
                                                </th>
                                                <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">
                                                    Total<br />Sold
                                                </th>
                                                <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">
                                                    Price<br />(₹)
                                                </th>
                                                <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">
                                                    Sales<br />(₹)
                                                </th>
                                                <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 w-24 text-xs uppercase tracking-wide border-b-2 border-blue-200">
                                                    Profit<br />(₹)
                                                </th>
                                            </tr>
                                        </thead>
                                        <tbody className="bg-white">
                                            {sortedCats.map(([catName, catData]) => {
                                                const isCollapsed = collapsedCategories[catName];
                                                const catSales = catData.products.reduce((s, p) => s + (parseFloat(p.total_sales) || 0), 0);
                                                const catProfit = catData.products.reduce((s, p) => s + (parseFloat(p.total_profit) || 0), 0);

                                                return (
                                                    <React.Fragment key={catName}>
                                                        <tr className="bg-gray-100 hover:bg-gray-200">
                                                            <td colSpan={colCount}
                                                                className="px-4 py-3 text-sm font-bold text-gray-800 uppercase tracking-wide sticky left-0 border-l-4 border-blue-500 bg-gray-100 hover:bg-gray-200 border-b border-gray-200">
                                                                <div className="flex items-center justify-between">
                                                                    <div className="flex items-center gap-2">
                                                                        <button onClick={() => toggleCategory(catName)} className="p-1">
                                                                            {isCollapsed
                                                                                ? <ChevronRight className="w-5 h-5 text-blue-600" />
                                                                                : <ChevronDown className="w-5 h-5 text-blue-600" />}
                                                                        </button>
                                                                        <span>{catName}</span>
                                                                        <span className="text-xs bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full font-normal normal-case ml-1">
                                                                            {catData.products.length} items
                                                                        </span>
                                                                    </div>
                                                                    <div className="flex gap-2">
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

                                                        {!isCollapsed && catData.products.map(product => {
                                                            const sold = parseFloat(product.total_sold) || 0;
                                                            return (
                                                                <tr key={product.product_id} className="hover:bg-gray-50">
                                                                    <td className="px-2 py-2 text-sm font-medium text-gray-900 sticky left-0 bg-white z-[1] border-b border-gray-200 text-center">
                                                                        <span className="block">{product.product_name}</span>
                                                                        {product.unit && (
                                                                            <span className="block text-xs text-gray-500">{product.unit}</span>
                                                                        )}
                                                                    </td>
                                                                    <td className="px-4 py-2 text-center text-sm text-gray-700 border-b border-gray-200">
                                                                        {fmt(product.total_intake)}
                                                                    </td>
                                                                    <td className={clsx(
                                                                        'px-4 py-2 text-center text-sm font-bold bg-orange-50 border-b border-gray-200',
                                                                        sold < 0 ? 'text-red-600' : 'text-orange-700'
                                                                    )}>
                                                                        {fmt(product.total_sold)}
                                                                    </td>
                                                                    <td className="px-4 py-2 text-center text-sm font-bold text-gray-700 bg-purple-50 border-b border-gray-200">
                                                                        {fmt(product.selling_price)}
                                                                    </td>
                                                                    <td className="px-4 py-2 text-center text-sm font-bold text-gray-900 bg-yellow-50 border-b border-gray-200 whitespace-nowrap">
                                                                        {currency(product.total_sales)}
                                                                    </td>
                                                                    <td className="px-4 py-2 text-center text-sm font-bold text-green-700 bg-green-50 border-b border-gray-200 whitespace-nowrap">
                                                                        {currency(product.total_profit)}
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
                        );
                    })()}

                </div>
            )}
        </div>
    );
};

export default SalespersonBreakdown;
