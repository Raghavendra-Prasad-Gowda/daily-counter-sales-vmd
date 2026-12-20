import React, { useState, useEffect, useCallback } from 'react';
import api from '../api/axios';
import clsx from 'clsx';
import {
    Calendar, CheckCircle, Clock, AlertCircle, IndianRupee,
    Users, User, ChevronDown, ChevronRight, ChevronsDown, ChevronsUp
} from 'lucide-react';
import { getIndiaDate } from '../utils/dateUtils';

const fmt = (val) => {
    if (val === null || val === undefined) return '—';
    const n = parseFloat(val);
    return isNaN(n) ? '—' : n.toFixed(2);
};

const currency = (val) =>
    (parseFloat(val) || 0).toLocaleString('en-IN', { style: 'currency', currency: 'INR' });

const formatShiftTime = (loginTime) => {
    if (!loginTime) return '';
    const [h] = loginTime.split(':').map(Number);
    if (h === 0) return '12AM';
    if (h < 12) return `${h}AM`;
    if (h === 12) return '12PM';
    return `${h - 12}PM`;
};

const formatFinalizedAt = (ts) => {
    if (!ts) return null;
    const d = new Date(ts);
    if (isNaN(d)) return null;
    return d.toLocaleString('en-IN', {
        day: '2-digit', month: 'short', year: 'numeric',
        hour: '2-digit', minute: '2-digit', hour12: true
    });
};

const SalespersonBreakdown = () => {
    const today = getIndiaDate();
    const [selectedDate, setSelectedDate] = useState(today);

    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);

    const [shiftMeta, setShiftMeta] = useState([]);
    const [products, setProducts] = useState([]);

    // Salesperson filter
    const [users, setUsers] = useState([]);
    const [selectedUserId, setSelectedUserId] = useState('');

    // Per-table collapse state: { [shiftId]: { [catName]: bool } }
    const [collapsedByTable, setCollapsedByTable] = useState({});

    useEffect(() => {
        api.get('/api/users')
            .then(res => {
                const nonAdmins = (res.data || []).filter(u => u.role !== 'admin');
                setUsers(nonAdmins);

                // Auto-select salesperson based on current India time
                const now = new Date();
                const indiaStr = now.toLocaleString('en-US', {
                    timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false
                });
                const [h, m] = indiaStr.split(':').map(Number);
                const totalMins = h * 60 + m;

                // 5:00 AM–10:00 AM → morning (index 0)
                // 10:01 AM–3:00 PM → midday (index 1)
                // 3:01 PM–4:59 AM  → evening/night (index 2)
                let autoIdx;
                if (totalMins >= 300 && totalMins <= 600) {
                    autoIdx = 0;
                } else if (totalMins >= 601 && totalMins <= 900) {
                    autoIdx = 1;
                } else {
                    autoIdx = 2;
                }

                if (nonAdmins[autoIdx]) {
                    setSelectedUserId(String(nonAdmins[autoIdx].id));
                }
            })
            .catch(() => setUsers([]));
    }, []);

    const fetchDay = useCallback(async (date, userId) => {
        setLoading(true); setError(null);
        try {
            const params = userId ? `?userId=${userId}` : '';
            const res = await api.get(`/api/inventory/daily/${date}/aggregate${params}`);
            setShiftMeta(res.data.shifts || []);
            setProducts(res.data.products || []);
        } catch (err) {
            setError(err.response?.data?.message || 'Failed to load data.');
            setShiftMeta([]); setProducts([]);
        } finally { setLoading(false); }
    }, []);

    useEffect(() => {
        setCollapsedByTable({});
        fetchDay(selectedDate, selectedUserId);
    }, [selectedDate, selectedUserId, fetchDay]);

    // ── Collapse helpers ─────────────────────────────────────────────────────
    const getCatCollapsed = (tableKey, catName, catIdx) => {
        const s = collapsedByTable[tableKey];
        if (s && catName in s) return s[catName];
        return catIdx !== 0;
    };

    // Flip the category's CURRENT state. Categories after the first start collapsed by default
    // (see getCatCollapsed), so the toggle must start from that default, not from "undefined".
    const toggleCat = (tableKey, cat, catIdx) =>
        setCollapsedByTable(prev => {
            const s = prev[tableKey];
            const current = s && cat in s ? s[cat] : catIdx !== 0;
            return { ...prev, [tableKey]: { ...(s || {}), [cat]: !current } };
        });

    const expandAllTable = (tableKey, cats) =>
        setCollapsedByTable(prev => ({
            ...prev,
            [tableKey]: Object.fromEntries(cats.map(c => [c, false]))
        }));

    const collapseAllTable = (tableKey, cats) =>
        setCollapsedByTable(prev => ({
            ...prev,
            [tableKey]: Object.fromEntries(cats.map(c => [c, true]))
        }));

    // ── Derived state ────────────────────────────────────────────────────────
    // If a salesperson is selected, only show shifts they participated in
    const visibleShiftEntries = shiftMeta
        .map((s, i) => [s, i])
        .filter(([s]) => !selectedUserId || (s.user_names && s.user_names.length > 0));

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

    const hasData = products.length > 0 && visibleShiftEntries.length > 0;

    const displayLabel = new Date(selectedDate + 'T00:00:00').toLocaleDateString(undefined, {
        weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
    });

    return (
        <div className="space-y-6">
            {/* ── Page header ─────────────────────────────────────────────── */}
            <div className="bg-slate-50/80 backdrop-blur-sm rounded-xl shadow-sm border border-slate-200 p-6 flex flex-col items-center gap-2">
                <h2 className="text-3xl font-extrabold text-gray-900">Sales Breakdown by Shift</h2>
                <p className="text-sm text-gray-500">Select a date and salesperson to view their exact entries</p>
            </div>

            {/* ── Filters ─────────────────────────────────────────────────── */}
            <div className="bg-slate-50/80 backdrop-blur-sm rounded-xl shadow-sm border border-slate-200 p-5 flex flex-col gap-4">
                <div className="flex flex-col md:flex-row md:items-center gap-4 w-full flex-wrap">
                    {/* Single date picker */}
                    <div className="flex items-center gap-3">
                        <Calendar className="w-4 h-4 text-gray-400" />
                        <span className="text-sm font-medium text-gray-600">Date:</span>
                        <div className="flex items-center bg-white px-3 py-2 md:py-3 rounded-lg border border-gray-200 shadow-sm min-h-[44px]">
                            <input
                                type="date"
                                aria-label="Breakdown date"
                                value={selectedDate}
                                max={today}
                                onChange={e => setSelectedDate(e.target.value)}
                                className="outline-none text-gray-700 font-medium touch-manipulation"
                            />
                        </div>
                    </div>

                    {/* Salesperson selector */}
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
                                <option value="">All Salespersons</option>
                                {users.map(u => (
                                    <option key={u.id} value={u.id}>{u.username}</option>
                                ))}
                            </select>
                        </div>
                    </div>

                    {/* Active filter badge */}
                    <div className="flex items-center gap-2 p-1.5 bg-blue-50/80 rounded-full px-4 border border-blue-100 min-h-[44px]">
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
                    <p className="text-lg font-medium">No data found for this selection.</p>
                </div>
            )}

            {!loading && !error && hasData && (
                <div className="space-y-6">

                    {/* ── Grand total summary ───────────────────────────────── */}
                    <div className="bg-gradient-to-r from-blue-700 to-blue-600 rounded-2xl p-6 text-white">
                        <h3 className="text-base font-bold mb-4 uppercase tracking-wide">
                            {selectedUserName ? `${selectedUserName} — ` : ''}Day Grand Total
                        </h3>
                        {/* Row 1: Sales Person Figures */}
                        <div className="flex flex-wrap gap-3 md:gap-4 mb-4">
                            {visibleShiftEntries.map(([shift, shiftIdx]) => {
                                let shiftSales = 0;
                                products.forEach(p => {
                                    const sd = p.shifts?.[shiftIdx];
                                    shiftSales += (parseFloat(sd?.sold_qty) || 0) * (parseFloat(p.selling_price) || 0);
                                });
                                return (
                                    <div key={shift.shift_id} className="bg-white/20 rounded-xl px-4 py-3 md:px-5 min-w-[140px] md:min-w-[150px]">
                                        <p className="text-sm text-blue-100 font-medium">{shift.shift_name}</p>
                                        <p className="text-xs text-blue-200 mb-1">{shift.user_names?.join(', ') || '—'}</p>
                                        <p className="text-xl font-bold">{currency(shiftSales)}</p>
                                    </div>
                                );
                            })}
                        </div>
                        {/* Row 2: Total Sales and Profit */}
                        <div className="flex flex-wrap gap-3 md:gap-4 pt-4 border-t border-white/20">
                            <div className="bg-yellow-500 rounded-xl px-4 py-3 md:px-5 min-w-[140px] md:min-w-[150px]">
                                <p className="text-sm text-yellow-100 font-medium">Total Sales</p>
                                <p className="text-xl font-bold">{currency(totalSales)}</p>
                            </div>
                            <div className="bg-green-600 rounded-xl px-4 py-3 md:px-5 min-w-[140px] md:min-w-[150px]">
                                <p className="text-sm text-green-100 font-medium">Total Profit</p>
                                <p className="text-xl font-bold">{currency(totalProfit)}</p>
                            </div>
                        </div>
                    </div>

                    {/* ── Per-shift tables ──────────────────────────────────── */}
                    {visibleShiftEntries.map(([shift, shiftIdx]) => {
                        const timeLabel = shift.is_last_shift ? '5PM' : formatShiftTime(shift.login_time);
                        const sortedCats = categor(products);
                        const catNames = sortedCats.map(([n]) => n);
                        // +1 for Profit column, +2 for route_return columns if applicable
                        const colCount = 10 + (shift.has_route_return ? 2 : 0);
                        const tableKey = shift.shift_id;
                        const finalizedLabel = formatFinalizedAt(shift.finalized_at);

                        let shiftSales = 0, shiftProfit = 0;
                        let gtOpening = 0, gtIntake = 0, gtIntake3pm = 0, gtRouteReturn = 0;
                        let gtFlow = 0, gtNightStock = 0, gtSoldQty = 0;
                        products.forEach(p => {
                            const sd = p.shifts?.[shiftIdx];
                            const qty = parseFloat(sd?.sold_qty) || 0;
                            shiftSales += qty * (parseFloat(p.selling_price) || 0);
                            shiftProfit += qty * ((parseFloat(p.selling_price) || 0) - (parseFloat(p.purchase_price) || 0));
                            gtOpening += parseFloat(sd?.opening) || 0;
                            gtIntake += parseFloat(sd?.intake) || 0;
                            gtIntake3pm += parseFloat(sd?.intake_3pm) || 0;
                            gtRouteReturn += parseFloat(sd?.route_return) || 0;
                            gtFlow += parseFloat(sd?.total_flow) || 0;
                            gtNightStock += parseFloat(sd?.night_stock) || 0;
                            gtSoldQty += qty;
                        });

                        return (
                            <div key={shift.shift_id} className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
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
                                            </h3>
                                            {shift.user_names?.length > 0 && (
                                                <p className="text-white/80 text-sm flex items-center gap-1">
                                                    <Users className="w-3.5 h-3.5" />{shift.user_names.join(', ')}
                                                </p>
                                            )}
                                            {/* Finalization timestamp */}
                                            {shift.is_finalized && finalizedLabel && (
                                                <p className="text-white/70 text-xs mt-0.5 flex items-center gap-1">
                                                    <Clock className="w-3 h-3" />
                                                    Finalized on {finalizedLabel}
                                                    {shift.finalized_by && ` by ${shift.finalized_by}`}
                                                </p>
                                            )}
                                        </div>
                                    </div>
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
                                                ✓ Finalized
                                            </span>
                                        ) : (
                                            <span className="bg-white/20 text-white text-xs font-semibold px-3 py-1.5 rounded-full">
                                                ⏳ Pending
                                            </span>
                                        )}
                                    </div>
                                </div>

                                {/* Expand / Collapse toolbar */}
                                <div className="flex gap-2 px-4 py-3 border-b border-gray-200 bg-gray-50">
                                    <button onClick={() => expandAllTable(tableKey, catNames)}
                                        className="flex items-center gap-2 px-3 py-2 md:px-4 md:py-2.5 bg-white text-gray-700 hover:bg-gray-100 rounded-lg text-xs md:text-sm font-medium border border-gray-200 touch-manipulation min-h-[44px]">
                                        <ChevronsDown className="w-3.5 h-3.5" /> Expand All
                                    </button>
                                    <button onClick={() => collapseAllTable(tableKey, catNames)}
                                        className="flex items-center gap-2 px-3 py-2 md:px-4 md:py-2.5 bg-white text-gray-700 hover:bg-gray-100 rounded-lg text-xs md:text-sm font-medium border border-gray-200 touch-manipulation min-h-[44px]">
                                        <ChevronsUp className="w-3.5 h-3.5" /> Collapse All
                                    </button>
                                </div>

                                {/* Table */}
                                <div className="overflow-x-auto overflow-y-auto max-h-[60vh]">
                                    <table className="min-w-full text-sm border-separate border-spacing-0">
                                        <thead className="sticky top-0 z-10">
                                            <tr>
                                                <th className="px-2 py-2 text-center font-bold text-blue-800 bg-blue-50 w-36 text-xs uppercase tracking-wide sticky left-0 z-30 border-b-2 border-r border-blue-200">Product</th>
                                                <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">Opening<br />Stock</th>
                                                <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">
                                                    {timeLabel ? `${timeLabel} Stock` : 'Stock'}<br />Received
                                                </th>
                                                {shift.has_route_return && (
                                                    <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">3PM Stock<br />Received</th>
                                                )}
                                                {shift.has_route_return && (
                                                    <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">Route<br />Returns</th>
                                                )}
                                                <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">Total</th>
                                                <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">
                                                    {shift.is_last_shift
                                                        ? <>Night<br />Stock</>
                                                        : shift.has_route_return
                                                            ? <>Midday Stock<br />Remaining</>
                                                            : <>Morning Shift<br />Stock Remaining</>}
                                                </th>
                                                <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">Sold<br />Qty</th>
                                                <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">Price<br />(₹)</th>
                                                <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 w-24 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">Sales<br />(₹)</th>
                                                <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 w-24 text-xs uppercase tracking-wide border-b-2 border-blue-200">Profit<br />(₹)</th>
                                            </tr>
                                        </thead>
                                        <tbody className="bg-white">
                                            {sortedCats.map(([catName, catData], catIdx) => {
                                                const isCollapsed = getCatCollapsed(tableKey, catName, catIdx);
                                                let catSales = 0, catProfit = 0;
                                                catData.products.forEach(p => {
                                                    const sd = p.shifts?.[shiftIdx];
                                                    const qty = parseFloat(sd?.sold_qty) || 0;
                                                    catSales += qty * (parseFloat(p.selling_price) || 0);
                                                    catProfit += qty * ((parseFloat(p.selling_price) || 0) - (parseFloat(p.purchase_price) || 0));
                                                });
                                                return (
                                                    <React.Fragment key={catName}>
                                                        <tr className="bg-gray-100 hover:bg-gray-200">
                                                            <td colSpan={colCount} className="px-4 py-3 text-sm font-bold text-gray-800 uppercase tracking-wide sticky left-0 border-l-4 border-blue-500 bg-gray-100 hover:bg-gray-200 border-b border-gray-200">
                                                                <div className="flex items-center justify-between">
                                                                    <div className="flex items-center gap-2">
                                                                        <button onClick={() => toggleCat(tableKey, catName, catIdx)} className="p-1">
                                                                            {isCollapsed ? <ChevronRight className="w-5 h-5 text-blue-600" /> : <ChevronDown className="w-5 h-5 text-blue-600" />}
                                                                        </button>
                                                                        <span>{catName}</span>
                                                                        <span className="text-xs bg-blue-100 text-blue-700 px-2 py-0.5 rounded-full font-normal normal-case ml-1">{catData.products.length} items</span>
                                                                    </div>
                                                                    <div className="flex gap-2">
                                                                        <span className="text-xs bg-yellow-100 text-yellow-800 px-3 py-1 rounded-full font-semibold normal-case">Sales: {currency(catSales)}</span>
                                                                        <span className="text-xs bg-green-100 text-green-800 px-3 py-1 rounded-full font-semibold normal-case">Profit: {currency(catProfit)}</span>
                                                                    </div>
                                                                </div>
                                                            </td>
                                                        </tr>
                                                        {!isCollapsed && catData.products.map(product => {
                                                            const sd = product.shifts?.[shiftIdx];
                                                            const soldQty = parseFloat(sd?.sold_qty) || 0;
                                                            const rowSales = soldQty * (parseFloat(product.selling_price) || 0);
                                                            const rowProfit = soldQty * ((parseFloat(product.selling_price) || 0) - (parseFloat(product.purchase_price) || 0));
                                                            return (
                                                                <tr key={`${shiftIdx}-${product.product_id}`} className="hover:bg-gray-50">
                                                                    <td className="px-2 py-2 text-sm font-medium text-gray-900 sticky left-0 bg-white z-[1] border-b border-gray-200 text-center">
                                                                        <span className="block">{product.product_name}</span>
                                                                        {product.unit && <span className="block text-xs text-gray-500">{product.unit}</span>}
                                                                    </td>
                                                                    <td className="px-4 py-2 text-center text-sm font-bold text-teal-700 bg-teal-50 border-b border-gray-200">{fmt(sd?.opening)}</td>
                                                                    <td className="px-4 py-2 text-center text-sm text-gray-700 border-b border-gray-200">{fmt(sd?.intake)}</td>
                                                                    {shift.has_route_return && (
                                                                        <td className="px-4 py-2 text-center text-sm text-gray-700 border-b border-gray-200">{fmt(sd?.intake_3pm)}</td>
                                                                    )}
                                                                    {shift.has_route_return && (
                                                                        <td className="px-4 py-2 text-center text-sm text-gray-700 border-b border-gray-200">{fmt(sd?.route_return)}</td>
                                                                    )}
                                                                    <td className="px-4 py-2 text-center text-sm font-bold text-blue-600 bg-blue-50 border-b border-gray-200">{fmt(sd?.total_flow)}</td>
                                                                    <td className="px-4 py-2 text-center text-sm text-gray-600 border-b border-gray-200">{fmt(sd?.night_stock)}</td>
                                                                    <td className={clsx('px-4 py-2 text-center text-sm font-bold bg-orange-50 border-b border-gray-200', soldQty < 0 ? 'text-red-600' : 'text-orange-700')}>{fmt(sd?.sold_qty)}</td>
                                                                    <td className="px-4 py-2 text-center text-sm font-bold text-gray-700 bg-purple-50 border-b border-gray-200">{fmt(product.selling_price)}</td>
                                                                    <td className="px-4 py-2 text-center text-sm font-bold text-gray-900 bg-yellow-50 border-b border-gray-200 whitespace-nowrap">{currency(rowSales)}</td>
                                                                    <td className="px-4 py-2 text-center text-sm font-bold text-green-700 bg-green-50 border-b border-gray-200 whitespace-nowrap">{currency(rowProfit)}</td>
                                                                </tr>
                                                            );
                                                        })}
                                                    </React.Fragment>
                                                );
                                            })}

                                            {/* Per-shift Grand Total Footer Row */}
                                            {products.length > 0 && (
                                                <tr className="bg-blue-800 border-t-2 border-blue-400">
                                                    <td className="px-2 py-2.5 text-center text-xs font-extrabold text-white uppercase tracking-widest sticky left-0 bg-blue-800 z-[1]">
                                                        TOTALS
                                                    </td>
                                                    <td className="px-4 py-2.5 text-center text-xs font-bold text-blue-100">
                                                        {gtOpening.toFixed(2)}
                                                    </td>
                                                    <td className="px-4 py-2.5 text-center text-xs font-bold text-blue-100">
                                                        {gtIntake.toFixed(2)}
                                                    </td>
                                                    {shift.has_route_return && (
                                                        <td className="px-4 py-2.5 text-center text-xs font-bold text-blue-100">
                                                            {gtIntake3pm.toFixed(2)}
                                                        </td>
                                                    )}
                                                    {shift.has_route_return && (
                                                        <td className="px-4 py-2.5 text-center text-xs font-bold text-blue-100">
                                                            {gtRouteReturn.toFixed(2)}
                                                        </td>
                                                    )}
                                                    <td className="px-4 py-2.5 text-center text-xs font-bold text-blue-200">
                                                        {gtFlow.toFixed(2)}
                                                    </td>
                                                    <td className="px-4 py-2.5 text-center text-xs font-bold text-blue-100">
                                                        {gtNightStock.toFixed(2)}
                                                    </td>
                                                    <td className="px-4 py-2.5 text-center text-xs font-bold text-orange-300">
                                                        {gtSoldQty.toFixed(2)}
                                                    </td>
                                                    <td className="px-4 py-2.5 text-center text-xs font-bold text-blue-300">
                                                        —
                                                    </td>
                                                    <td className="px-4 py-2.5 text-center text-xs font-bold text-yellow-300 whitespace-nowrap">
                                                        {currency(shiftSales)}
                                                    </td>
                                                    <td className="px-4 py-2.5 text-center text-xs font-bold text-green-300 whitespace-nowrap">
                                                        {currency(shiftProfit)}
                                                    </td>
                                                </tr>
                                            )}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
};

export default SalespersonBreakdown;
