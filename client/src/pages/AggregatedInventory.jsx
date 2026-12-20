import React, { useState, useEffect, useCallback } from 'react';
import api from '../api/axios';
import clsx from 'clsx';
import {
    Calendar, CheckCircle, Clock, AlertCircle, Users,
    ChevronDown, ChevronRight, ChevronsDown, ChevronsUp
} from 'lucide-react';
import { getIndiaDate } from '../utils/dateUtils';

const fmt = (val) => {
    if (val === null || val === undefined) return '—';
    const n = parseFloat(val);
    return isNaN(n) ? '—' : n.toFixed(2);
};

const currency = (val) =>
    (parseFloat(val) || 0).toLocaleString('en-IN', { style: 'currency', currency: 'INR' });

const formatFinalizedAt = (ts) => {
    if (!ts) return null;
    const d = new Date(ts);
    if (isNaN(d)) return null;
    return d.toLocaleString('en-IN', {
        day: '2-digit', month: 'short',
        hour: '2-digit', minute: '2-digit', hour12: true
    });
};

// ─────────────────────────────────────────────────────────────────────────────
// ShiftStatusBar
// ─────────────────────────────────────────────────────────────────────────────
const ShiftStatusBar = ({ shifts }) => {
    if (!shifts || shifts.length === 0) return null;
    return (
        <div className="flex flex-wrap gap-3 p-4 bg-white rounded-xl border border-gray-200 shadow-sm">
            {shifts.map((shift) => (
                <div
                    key={shift.shift_id}
                    className={clsx(
                        'flex items-center gap-3 px-4 py-3 rounded-xl border flex-1 min-w-[160px] md:min-w-[200px]',
                        shift.is_finalized ? 'bg-green-50 border-green-200' : 'bg-amber-50 border-amber-200'
                    )}
                >
                    <div className={clsx(
                        'w-10 h-10 md:w-9 md:h-9 rounded-full flex items-center justify-center shrink-0',
                        shift.is_finalized ? 'bg-green-100' : 'bg-amber-100'
                    )}>
                        {shift.is_finalized
                            ? <CheckCircle className="w-5 h-5 text-green-600" />
                            : <Clock className="w-5 h-5 text-amber-600" />}
                    </div>
                    <div className="min-w-0">
                        <p className={clsx(
                            'text-sm font-bold truncate',
                            shift.is_finalized ? 'text-green-800' : 'text-amber-800'
                        )}>
                            {shift.shift_name}
                        </p>
                        {shift.user_names && shift.user_names.length > 0 && (
                            <p className="text-xs text-gray-500 flex items-center gap-1 mt-0.5">
                                <Users className="w-3 h-3" />
                                {shift.user_names.join(', ')}
                            </p>
                        )}
                        {shift.is_finalized ? (
                            <p className="text-xs text-green-700 mt-0.5 flex items-center gap-1">
                                <Clock className="w-3 h-3" />
                                {formatFinalizedAt(shift.finalized_at)
                                    ? `Finalized at ${formatFinalizedAt(shift.finalized_at)}`
                                    : `Finalized by ${shift.finalized_by || 'system'}`}
                            </p>
                        ) : (
                            <p className="text-xs text-amber-700 mt-0.5">Pending finalization</p>
                        )}
                    </div>
                </div>
            ))}
        </div>
    );
};

// ─────────────────────────────────────────────────────────────────────────────
// Main component
// ─────────────────────────────────────────────────────────────────────────────
const AggregatedInventory = () => {
    const [selectedDate, setSelectedDate] = useState(getIndiaDate());
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);
    const [shiftMeta, setShiftMeta] = useState([]);
    const [products, setProducts] = useState([]);
    const [collapsedCategories, setCollapsedCategories] = useState({});

    const fetchData = useCallback(async (date) => {
        setLoading(true);
        setError(null);
        try {
            const res = await api.get(`/api/inventory/daily/${date}/aggregate`);
            setShiftMeta(res.data.shifts || []);
            const loaded = res.data.products || [];
            setProducts(loaded);
            // Initial collapse state is set with the data (first category open, rest collapsed), not in a
            // later effect, so an early Expand / Collapse click can never be overwritten by it.
            if (loaded.length > 0) {
                const cats = [...new Set(loaded.map(p => p.category || 'Uncategorised'))];
                setCollapsedCategories(prev => {
                    if (Object.keys(prev).length > 0) return prev;
                    return Object.fromEntries(cats.map((cat, i) => [cat, i !== 0]));
                });
            }
        } catch (err) {
            setError(err.response?.data?.message || 'Failed to load aggregated inventory.');
            setShiftMeta([]);
            setProducts([]);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchData(selectedDate);
    }, [selectedDate, fetchData]);

    const toggleCategory = (cat) =>
        setCollapsedCategories(prev => ({ ...prev, [cat]: !prev[cat] }));

    const expandAll = () =>
        setCollapsedCategories(prev => Object.fromEntries(Object.keys(prev).map(k => [k, false])));

    const collapseAll = () =>
        setCollapsedCategories(prev => Object.fromEntries(Object.keys(prev).map(k => [k, true])));

    // ── Derived totals ────────────────────────────────────────────────────────
    const totalSales = products.reduce((s, p) => s + (parseFloat(p.total_sales) || 0), 0);
    const totalProfit = products.reduce((s, p) => s + (parseFloat(p.total_profit) || 0), 0);
    const totalStockReceived = products.reduce((s, p) =>
        s + (parseFloat(p.day_opening) || 0) + (parseFloat(p.total_intake) || 0) + (parseFloat(p.total_route_return) || 0), 0);
    const totalSoldQty = products.reduce((s, p) => s + (parseFloat(p.total_sold) || 0), 0);
    const totalRemainingStock = products.reduce((s, p) => s + (parseFloat(p.final_night_stock) || 0), 0);

    // ── Per-shift sales (for the summary card) ────────────────────────────
    const shiftSalesList = shiftMeta.map((shift, shiftIdx) => {
        const sales = products.reduce((s, p) => {
            const sd = p.shifts?.[shiftIdx];
            return s + (parseFloat(sd?.sold_qty) || 0) * (parseFloat(p.selling_price) || 0);
        }, 0);
        return { ...shift, sales };
    });

    const categorised = products.reduce((acc, p) => {
        const cat = p.category || 'Uncategorised';
        if (!acc[cat]) acc[cat] = { products: [], sales: 0, profit: 0, order: p.category_order ?? 999 };
        acc[cat].products.push(p);
        acc[cat].sales += parseFloat(p.total_sales) || 0;
        acc[cat].profit += parseFloat(p.total_profit) || 0;
        return acc;
    }, {});

    const sortedCategories = Object.entries(categorised).sort((a, b) => a[1].order - b[1].order);
    // All shifts must be finalized before showing remaining stock
    const allShiftsFinalized = shiftMeta.length > 0 && shiftMeta.every(s => s.is_finalized);

    // Product + Total Stock Received + Sold + Remaining + Price + Sales + Profit
    const colCount = 7;

    return (
        <div className="space-y-6">
            {/* ── Page header ─────────────────────────────────────────────── */}
            <div className="bg-slate-50/80 backdrop-blur-sm rounded-xl shadow-sm border border-slate-200 p-6 flex flex-col items-center gap-2">
                <h2 className="text-3xl font-extrabold text-gray-900">Daily Sales Summary</h2>
                <p className="text-sm text-gray-500">Full-day totals across all shifts</p>
            </div>

            {/* ── Date selector + summary cards ───────────────────────────── */}
            <div className="bg-slate-50/80 backdrop-blur-sm rounded-xl shadow-sm border border-slate-200 p-6 flex flex-col gap-4">
                <div className="flex flex-col md:flex-row md:items-center gap-6 w-full">
                    <div className="flex items-center gap-3">
                        <Calendar className="w-4 h-4 text-gray-400" />
                        <span className="text-sm font-medium text-gray-600">Select Date:</span>
                        <div className="flex items-center bg-white px-3 py-2 rounded-lg border border-gray-200 shadow-sm">
                            <input
                                type="date"
                                aria-label="Select date"
                                value={selectedDate}
                                max={getIndiaDate()}
                                onChange={(e) => setSelectedDate(e.target.value)}
                                className="outline-none text-gray-700 font-medium"
                            />
                        </div>
                    </div>
                    <div className="flex items-center gap-2 p-1.5 bg-blue-50/80 rounded-full px-4 border border-blue-100">
                        <span className="text-sm font-medium text-blue-600">Consolidated view for</span>
                        <span className="text-sm font-bold text-blue-800">
                            {new Date(selectedDate + 'T00:00:00').toLocaleDateString(undefined, {
                                weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
                            })}
                        </span>
                    </div>
                </div>

            </div>

            {/* ── Shift status bar ─────────────────────────────────────────── */}
            {!loading && shiftMeta.length > 0 && <ShiftStatusBar shifts={shiftMeta} />}

            {/* ── Grand total summary card ──────────────────────────────────── */}
            {!loading && products.length > 0 && (
                <div className="bg-gradient-to-r from-blue-700 to-blue-600 rounded-2xl p-6 text-white">
                    <h3 className="text-base font-bold mb-4 uppercase tracking-wide">Day Grand Total</h3>
                    {/* Row 1: Sales Person Figures */}
                    <div className="flex flex-wrap gap-3 md:gap-4 mb-4">
                        {shiftSalesList.map(shift => (
                            <div key={shift.shift_id} className="bg-white/20 rounded-xl px-4 py-3 md:px-5 min-w-[140px] md:min-w-[150px]">
                                <p className="text-sm text-blue-100 font-medium">{shift.shift_name}</p>
                                <p className="text-xs text-blue-200 mb-1">{shift.user_names?.join(', ') || '—'}</p>
                                <p className="text-xl font-bold">{currency(shift.sales)}</p>
                            </div>
                        ))}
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
            )}

            {/* ── Main table ───────────────────────────────────────────────── */}
            <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
                {loading && (
                    <div className="flex flex-col items-center justify-center py-20 gap-4">
                        <span className="text-5xl animate-bounce">🥛</span>
                        <p className="text-blue-700 font-semibold tracking-wide">Loading…</p>
                    </div>
                )}

                {!loading && error && (
                    <div className="flex items-center gap-2 p-6 text-red-600">
                        <AlertCircle className="w-5 h-5" />
                        <span>{error}</span>
                    </div>
                )}

                {!loading && !error && products.length === 0 && (
                    <div className="flex flex-col items-center justify-center py-20 text-gray-400">
                        <AlertCircle className="w-10 h-10 mb-2" />
                        <p className="text-lg font-medium">No inventory data for this date.</p>
                    </div>
                )}

                {!loading && !error && products.length > 0 && (
                    <>
                        {/* Expand / Collapse toolbar — matches salesperson view */}
                        <div className="flex gap-2 p-3 border-b border-gray-200 bg-gray-50">
                            <button
                                onClick={expandAll}
                                className="flex items-center gap-2 px-4 py-2 md:py-2.5 bg-white text-gray-700 hover:bg-gray-100 rounded-lg text-sm font-medium border border-gray-200 touch-manipulation min-h-[44px]"
                            >
                                <ChevronsDown className="w-4 h-4" /> Expand All
                            </button>
                            <button
                                onClick={collapseAll}
                                className="flex items-center gap-2 px-4 py-2 md:py-2.5 bg-white text-gray-700 hover:bg-gray-100 rounded-lg text-sm font-medium border border-gray-200 touch-manipulation min-h-[44px]"
                            >
                                <ChevronsUp className="w-4 h-4" /> Collapse All
                            </button>
                        </div>

                        <div className="overflow-x-auto overflow-y-auto max-h-[70vh]">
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
                                        <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border-b-2 border-r border-blue-200">
                                            Remaining<br />Stock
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
                                    {sortedCategories.map(([catName, catData]) => {
                                        const isCollapsed = collapsedCategories[catName];
                                        return (
                                            <React.Fragment key={catName}>
                                                {/* Category header row */}
                                                <tr className="bg-gray-100 hover:bg-gray-200 scroll-mt-20">
                                                    <td
                                                        colSpan={colCount}
                                                        className="px-4 py-3 text-sm font-bold text-gray-800 uppercase tracking-wide sticky left-0 border-l-4 border-blue-500 bg-gray-100 hover:bg-gray-200 border-b border-gray-200"
                                                    >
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
                                                            <div className="flex gap-3">
                                                                <span className="text-xs bg-yellow-100 text-yellow-800 px-3 py-1 rounded-full font-semibold normal-case">
                                                                    Sales: {currency(catData.sales)}
                                                                </span>
                                                                <span className="text-xs bg-green-100 text-green-800 px-3 py-1 rounded-full font-semibold normal-case">
                                                                    Profit: {currency(catData.profit)}
                                                                </span>
                                                            </div>
                                                        </div>
                                                    </td>
                                                </tr>

                                                {/* Product rows — only when not collapsed */}
                                                {!isCollapsed && catData.products.map((product) => {
                                                    const sold = parseFloat(product.total_sold) || 0;
                                                    return (
                                                        <tr key={product.product_id} className="hover:bg-gray-50">
                                                            <td className="px-2 py-2 text-sm font-medium text-gray-900 sticky left-0 bg-white z-[1] text-center border-b border-gray-200">
                                                                <span className="block">{product.product_name}</span>
                                                                {product.unit && <span className="block text-xs text-gray-500">{product.unit}</span>}
                                                            </td>
                                                            <td className="px-4 py-2 text-center text-sm text-gray-700 border-b border-gray-200">
                                                                {fmt(
                                                                    (parseFloat(product.day_opening) || 0) +
                                                                    (parseFloat(product.total_intake) || 0) +
                                                                    (parseFloat(product.total_route_return) || 0)
                                                                )}
                                                            </td>
                                                            <td className={clsx(
                                                                'px-4 py-2 text-center text-sm font-bold bg-orange-50 border-b border-gray-200',
                                                                sold < 0 ? 'text-red-600' : 'text-orange-700'
                                                            )}>
                                                                {fmt(product.total_sold)}
                                                            </td>
                                                            <td className="px-4 py-2 text-center text-sm font-bold border-b border-gray-200">
                                                                {allShiftsFinalized
                                                                    ? <span className="text-teal-700 bg-teal-50 px-2 py-0.5 rounded">{fmt(product.final_night_stock)}</span>
                                                                    : <span className="text-amber-600 bg-amber-50 px-2 py-0.5 rounded text-xs">Pending</span>
                                                                }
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

                                    {/* Grand Total Footer Row */}
                                    {products.length > 0 && (
                                        <tr className="bg-blue-800 border-t-2 border-blue-400">
                                            <td className="px-2 py-2.5 text-center text-xs font-extrabold text-white uppercase tracking-widest sticky left-0 bg-blue-800 z-[1]">
                                                TOTALS
                                            </td>
                                            <td className="px-4 py-2.5 text-center text-xs font-bold text-blue-100">
                                                {totalStockReceived.toFixed(2)}
                                            </td>
                                            <td className="px-4 py-2.5 text-center text-xs font-bold text-orange-300">
                                                {totalSoldQty.toFixed(2)}
                                            </td>
                                            <td className="px-4 py-2.5 text-center text-xs font-bold text-blue-100">
                                                {allShiftsFinalized
                                                    ? totalRemainingStock.toFixed(2)
                                                    : <span className="text-amber-400 text-xs">Pending</span>
                                                }
                                            </td>
                                            <td className="px-4 py-2.5 text-center text-xs font-bold text-blue-300">
                                                —
                                            </td>
                                            <td className="px-4 py-2.5 text-center text-xs font-bold text-yellow-300 whitespace-nowrap">
                                                {currency(totalSales)}
                                            </td>
                                            <td className="px-4 py-2.5 text-center text-xs font-bold text-green-300 whitespace-nowrap">
                                                {currency(totalProfit)}
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </>
                )}
            </div>
        </div>
    );
};

export default AggregatedInventory;
