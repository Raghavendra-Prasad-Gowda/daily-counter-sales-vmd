import { useState, useEffect, useCallback } from 'react';
import api from '../api/axios';
import clsx from 'clsx';
import { Calendar, CheckCircle, Clock, AlertCircle, IndianRupee, TrendingUp, Users } from 'lucide-react';
import { getIndiaDate } from '../utils/dateUtils';

// ─────────────────────────────────────────────────────────────────────────────
// Helper: format a decimal value for display
// ─────────────────────────────────────────────────────────────────────────────
const fmt = (val) => {
    if (val === null || val === undefined) return '—';
    const n = parseFloat(val);
    return isNaN(n) ? '—' : n.toFixed(2);
};

const currency = (val) =>
    (parseFloat(val) || 0).toLocaleString('en-IN', { style: 'currency', currency: 'INR' });

// ─────────────────────────────────────────────────────────────────────────────
// ShiftStatusBar — shows each shift's finalization status at the top
// ─────────────────────────────────────────────────────────────────────────────
const ShiftStatusBar = ({ shifts }) => {
    if (!shifts || shifts.length === 0) return null;

    return (
        <div className="flex flex-wrap gap-4 p-4 bg-white rounded-xl border border-gray-200 shadow-sm">
            {shifts.map((shift) => (
                <div
                    key={shift.shift_id}
                    className={clsx(
                        'flex items-center gap-3 px-4 py-3 rounded-xl border flex-1 min-w-[200px]',
                        shift.is_finalized
                            ? 'bg-green-50 border-green-200'
                            : 'bg-amber-50 border-amber-200'
                    )}
                >
                    <div className={clsx(
                        'w-9 h-9 rounded-full flex items-center justify-center shrink-0',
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
                            <span className="font-normal text-xs ml-1 opacity-70">({shift.login_time})</span>
                        </p>
                        {shift.user_names && shift.user_names.length > 0 && (
                            <p className="text-xs text-gray-500 flex items-center gap-1 mt-0.5">
                                <Users className="w-3 h-3" />
                                {shift.user_names.join(', ')}
                            </p>
                        )}
                        {shift.is_finalized ? (
                            <p className="text-xs text-green-700 mt-0.5">
                                Finalized by {shift.finalized_by || 'system'}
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

    const fetchData = useCallback(async (date) => {
        setLoading(true);
        setError(null);
        try {
            const res = await api.get(`/api/inventory/daily/${date}/aggregate`);
            setShiftMeta(res.data.shifts || []);
            setProducts(res.data.products || []);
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

    // ── Derived totals ────────────────────────────────────────────────────────
    const totalSales = products.reduce((s, p) => s + (parseFloat(p.total_sales) || 0), 0);
    const totalProfit = products.reduce((s, p) => s + (parseFloat(p.total_profit) || 0), 0);

    // Group products by category to render category sub-headers
    const categorised = products.reduce((acc, p) => {
        const cat = p.category || 'Uncategorised';
        if (!acc[cat]) acc[cat] = { products: [], sales: 0, profit: 0, order: p.category_order ?? 999 };
        acc[cat].products.push(p);
        acc[cat].sales += parseFloat(p.total_sales) || 0;
        acc[cat].profit += parseFloat(p.total_profit) || 0;
        return acc;
    }, {});

    const sortedCategories = Object.entries(categorised).sort((a, b) => a[1].order - b[1].order);

    // Check if any shift has route returns (to decide whether to show that column)
    const anyRouteReturn = products.some(p => (parseFloat(p.total_route_return) || 0) > 0);

    return (
        <div className="space-y-6">
            {/* ── Page header ─────────────────────────────────────────────── */}
            <div className="bg-slate-50/80 backdrop-blur-sm rounded-xl shadow-sm border border-slate-200 p-6 flex flex-col items-center gap-2">
                <h2 className="text-3xl font-extrabold text-gray-900">Daily Sales Summary</h2>
                <p className="text-sm text-gray-500">Full-day totals across all shifts — same columns as the counter</p>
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
                                value={selectedDate}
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

                {/* Summary cards */}
                {!loading && products.length > 0 && (
                    <div className="flex flex-wrap gap-4 mt-1">
                        <div className="flex items-center gap-2 bg-yellow-50 border border-yellow-200 rounded-lg px-4 py-2">
                            <IndianRupee className="w-4 h-4 text-yellow-600" />
                            <span className="text-sm font-medium text-yellow-700">Total Sales:</span>
                            <span className="text-sm font-bold text-yellow-900">{currency(totalSales)}</span>
                        </div>
                        <div className="flex items-center gap-2 bg-green-50 border border-green-200 rounded-lg px-4 py-2">
                            <TrendingUp className="w-4 h-4 text-green-600" />
                            <span className="text-sm font-medium text-green-700">Total Profit:</span>
                            <span className="text-sm font-bold text-green-900">{currency(totalProfit)}</span>
                        </div>
                    </div>
                )}
            </div>

            {/* ── Shift status bar ─────────────────────────────────────────── */}
            {!loading && shiftMeta.length > 0 && <ShiftStatusBar shifts={shiftMeta} />}

            {/* ── Main table (Daily Sales Counter style) ───────────────────── */}
            <div className="bg-white rounded-2xl border border-gray-200 shadow-md overflow-hidden">
                {loading && (
                    <div className="flex items-center justify-center py-20 text-gray-500">
                        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600 mr-3" />
                        Loading...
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
                    <div className="overflow-x-auto">
                        <table className="min-w-full text-xs border-collapse">
                            <thead>
                                <tr className="bg-gray-800 text-white">
                                    <th className="px-3 py-3 text-left font-semibold border border-gray-700 sticky left-0 bg-gray-800 z-10 whitespace-nowrap">
                                        Product
                                    </th>
                                    <th className="px-3 py-3 text-center font-semibold border border-gray-700 whitespace-nowrap">
                                        Unit
                                    </th>
                                    <th className="px-3 py-3 text-center font-semibold border border-gray-700 whitespace-nowrap bg-teal-800">
                                        Opening<br />Stock
                                    </th>
                                    <th className="px-3 py-3 text-center font-semibold border border-gray-700 whitespace-nowrap">
                                        Total<br />Intake
                                    </th>
                                    {anyRouteReturn && (
                                        <th className="px-3 py-3 text-center font-semibold border border-gray-700 whitespace-nowrap">
                                            Route<br />Returns
                                        </th>
                                    )}
                                    <th className="px-3 py-3 text-center font-semibold border border-gray-700 whitespace-nowrap bg-blue-800">
                                        Total<br />Available
                                    </th>
                                    <th className="px-3 py-3 text-center font-semibold border border-gray-700 whitespace-nowrap">
                                        Night<br />Stock
                                    </th>
                                    <th className="px-3 py-3 text-center font-semibold border border-gray-700 whitespace-nowrap bg-orange-800">
                                        Total<br />Sold
                                    </th>
                                    <th className="px-3 py-3 text-center font-semibold border border-gray-700 whitespace-nowrap bg-purple-800">
                                        Price<br />(₹)
                                    </th>
                                    <th className="px-3 py-3 text-center font-semibold border border-gray-700 whitespace-nowrap bg-yellow-700">
                                        Sales<br />(₹)
                                    </th>
                                    <th className="px-3 py-3 text-center font-semibold border border-gray-700 whitespace-nowrap bg-green-800">
                                        Profit<br />(₹)
                                    </th>
                                </tr>
                            </thead>

                            <tbody>
                                {sortedCategories.map(([catName, catData]) => {
                                    const colCount = 8 + (anyRouteReturn ? 1 : 0) + 2; // product+unit+open+intake+[rr]+avail+night+sold+price+sales+profit
                                    return (
                                        <>
                                            {/* Category sub-header */}
                                            <tr key={`cat-${catName}`} className="bg-gray-100">
                                                <td
                                                    colSpan={colCount}
                                                    className="px-4 py-2 font-bold text-gray-800 uppercase tracking-wide text-xs border-l-4 border-blue-500 border-b border-gray-200"
                                                >
                                                    <div className="flex items-center justify-between">
                                                        <span>{catName} <span className="text-blue-500 font-normal normal-case">({catData.products.length} items)</span></span>
                                                        <div className="flex gap-4">
                                                            <span className="bg-yellow-100 text-yellow-800 px-2 py-0.5 rounded-full font-semibold normal-case">
                                                                Sales: {currency(catData.sales)}
                                                            </span>
                                                            <span className="bg-green-100 text-green-800 px-2 py-0.5 rounded-full font-semibold normal-case">
                                                                Profit: {currency(catData.profit)}
                                                            </span>
                                                        </div>
                                                    </div>
                                                </td>
                                            </tr>

                                            {/* Product rows */}
                                            {catData.products.map((product) => {
                                                // Total Available = day_opening + total_intake + total_route_return
                                                const opening = parseFloat(product.day_opening) || 0;
                                                const intake = parseFloat(product.total_intake) || 0;
                                                const routeRet = parseFloat(product.total_route_return) || 0;
                                                const totalAvail = opening + intake + routeRet;

                                                return (
                                                    <tr key={product.product_id} className="hover:bg-gray-50">
                                                        {/* Product name */}
                                                        <td className="px-3 py-2 whitespace-nowrap font-medium text-gray-900 sticky left-0 bg-white z-[1] border-b border-gray-200">
                                                            <span>{product.product_name}</span>
                                                            {product.product_full_name !== product.product_name && (
                                                                <span className="block text-xs text-gray-400">{product.product_full_name}</span>
                                                            )}
                                                        </td>
                                                        {/* Unit */}
                                                        <td className="px-3 py-2 text-center text-gray-500 border-b border-gray-200">
                                                            {product.unit}
                                                        </td>
                                                        {/* Opening Stock */}
                                                        <td className="px-3 py-2 text-center font-bold text-teal-700 bg-teal-50 border-b border-gray-200">
                                                            {fmt(product.day_opening)}
                                                        </td>
                                                        {/* Total Intake */}
                                                        <td className="px-3 py-2 text-center text-gray-700 border-b border-gray-200">
                                                            {fmt(product.total_intake)}
                                                        </td>
                                                        {/* Route Returns */}
                                                        {anyRouteReturn && (
                                                            <td className="px-3 py-2 text-center text-gray-700 border-b border-gray-200">
                                                                {(parseFloat(product.total_route_return) || 0) > 0
                                                                    ? fmt(product.total_route_return)
                                                                    : '—'}
                                                            </td>
                                                        )}
                                                        {/* Total Available */}
                                                        <td className="px-3 py-2 text-center font-semibold text-blue-700 bg-blue-50 border-b border-gray-200">
                                                            {fmt(totalAvail)}
                                                        </td>
                                                        {/* Night Stock */}
                                                        <td className="px-3 py-2 text-center text-gray-600 border-b border-gray-200">
                                                            {fmt(product.final_night_stock)}
                                                        </td>
                                                        {/* Total Sold */}
                                                        <td className={clsx(
                                                            'px-3 py-2 text-center font-bold bg-orange-50 border-b border-gray-200',
                                                            (parseFloat(product.total_sold) || 0) < 0 ? 'text-red-600' : 'text-orange-800'
                                                        )}>
                                                            {fmt(product.total_sold)}
                                                        </td>
                                                        {/* Price */}
                                                        <td className="px-3 py-2 text-center font-bold text-gray-700 bg-purple-50 border-b border-gray-200">
                                                            {fmt(product.selling_price)}
                                                        </td>
                                                        {/* Sales */}
                                                        <td className="px-3 py-2 text-center font-bold text-gray-900 bg-yellow-50 border-b border-gray-200 whitespace-nowrap">
                                                            {currency(product.total_sales)}
                                                        </td>
                                                        {/* Profit */}
                                                        <td className="px-3 py-2 text-center font-bold text-green-700 bg-green-50 border-b border-gray-200 whitespace-nowrap">
                                                            {currency(product.total_profit)}
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                        </>
                                    );
                                })}

                                {/* Grand total row */}
                                <tr className="bg-gray-800 text-white font-bold text-xs">
                                    <td colSpan={7 + (anyRouteReturn ? 1 : 0)} className="px-4 py-3 text-right uppercase tracking-wide">
                                        Day Grand Total
                                    </td>
                                    <td className="px-3 py-3 text-center">—</td>
                                    <td className="px-3 py-3 text-center">—</td>
                                    <td className="px-3 py-3 text-center bg-yellow-700 whitespace-nowrap">
                                        {currency(totalSales)}
                                    </td>
                                    <td className="px-3 py-3 text-center bg-green-700 whitespace-nowrap">
                                        {currency(totalProfit)}
                                    </td>
                                </tr>
                            </tbody>
                        </table>
                    </div>
                )}
            </div>
        </div>
    );
};

export default AggregatedInventory;
