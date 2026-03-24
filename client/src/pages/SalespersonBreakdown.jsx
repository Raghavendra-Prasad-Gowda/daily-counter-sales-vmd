import { useState, useEffect, useCallback } from 'react';
import api from '../api/axios';
import clsx from 'clsx';
import { Calendar, CheckCircle, Clock, AlertCircle, IndianRupee, TrendingUp, Users, User } from 'lucide-react';
import { getIndiaDate } from '../utils/dateUtils';

const fmt = (val) => {
    if (val === null || val === undefined) return '—';
    const n = parseFloat(val);
    return isNaN(n) ? '—' : n.toFixed(2);
};

const currency = (val) =>
    (parseFloat(val) || 0).toLocaleString('en-IN', { style: 'currency', currency: 'INR' });

const SalespersonBreakdown = () => {
    const [selectedDate, setSelectedDate] = useState(getIndiaDate());
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);
    const [shiftMeta, setShiftMeta] = useState([]);
    const [products, setProducts] = useState([]);

    // Salesperson filter
    const [users, setUsers] = useState([]);
    const [selectedUserId, setSelectedUserId] = useState('');

    // Fetch all salesperson users once on mount
    useEffect(() => {
        api.get('/api/users')
            .then(res => {
                // Only include non-admin salesperson users
                const salespersons = (res.data || []).filter(
                    u => u.role !== 'admin' && !u.isSuperAdmin
                );
                setUsers(salespersons);
            })
            .catch(() => setUsers([]));
    }, []);

    const fetchData = useCallback(async (date, userId) => {
        setLoading(true);
        setError(null);
        try {
            const params = userId ? `?userId=${userId}` : '';
            const res = await api.get(`/api/inventory/daily/${date}/aggregate${params}`);
            setShiftMeta(res.data.shifts || []);
            setProducts(res.data.products || []);
        } catch (err) {
            setError(err.response?.data?.message || 'Failed to load breakdown data.');
            setShiftMeta([]);
            setProducts([]);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchData(selectedDate, selectedUserId);
    }, [selectedDate, selectedUserId, fetchData]);

    const totalSales = products.reduce((s, p) => s + (parseFloat(p.total_sales) || 0), 0);
    const totalProfit = products.reduce((s, p) => s + (parseFloat(p.total_profit) || 0), 0);

    // Group products by category
    const categorised = products.reduce((acc, p) => {
        const cat = p.category || 'Uncategorised';
        if (!acc[cat]) acc[cat] = { products: [], order: p.category_order ?? 999 };
        acc[cat].products.push(p);
        return acc;
    }, {});
    const sortedCategories = Object.entries(categorised).sort((a, b) => a[1].order - b[1].order);

    const selectedUserName = selectedUserId
        ? users.find(u => String(u.id) === String(selectedUserId))?.username || 'Selected User'
        : null;

    return (
        <div className="space-y-6">
            {/* ── Page header ─────────────────────────────────────────────── */}
            <div className="bg-slate-50/80 backdrop-blur-sm rounded-xl shadow-sm border border-slate-200 p-6 flex flex-col items-center gap-2">
                <h2 className="text-3xl font-extrabold text-gray-900">Sales Breakdown by Shift</h2>
                <p className="text-sm text-gray-500">Per-shift detail showing each salesperson's contribution</p>
            </div>

            {/* ── Filters: Date + Salesperson ─────────────────────────────── */}
            <div className="bg-slate-50/80 backdrop-blur-sm rounded-xl shadow-sm border border-slate-200 p-6 flex flex-col gap-4">
                <div className="flex flex-col md:flex-row md:items-center gap-4 w-full flex-wrap">
                    {/* Date picker */}
                    <div className="flex items-center gap-3">
                        <Calendar className="w-4 h-4 text-gray-400" />
                        <span className="text-sm font-medium text-gray-600">Date:</span>
                        <div className="flex items-center bg-white px-3 py-2 rounded-lg border border-gray-200 shadow-sm">
                            <input
                                type="date"
                                value={selectedDate}
                                onChange={(e) => setSelectedDate(e.target.value)}
                                className="outline-none text-gray-700 font-medium"
                            />
                        </div>
                    </div>

                    {/* Salesperson selector */}
                    <div className="flex items-center gap-3">
                        <User className="w-4 h-4 text-gray-400" />
                        <span className="text-sm font-medium text-gray-600">Salesperson:</span>
                        <div className="flex items-center bg-white px-3 py-2 rounded-lg border border-gray-200 shadow-sm">
                            <select
                                value={selectedUserId}
                                onChange={(e) => setSelectedUserId(e.target.value)}
                                className="outline-none text-gray-700 font-medium pr-2 bg-transparent"
                            >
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
                            {selectedUserName ? `${selectedUserName} •` : 'All shifts •'}
                        </span>
                        <span className="text-sm font-bold text-blue-800">
                            {new Date(selectedDate + 'T00:00:00').toLocaleDateString(undefined, {
                                weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
                            })}
                        </span>
                    </div>
                </div>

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

            {/* ── Loading / error / empty states ───────────────────────────── */}
            {loading && (
                <div className="flex flex-col items-center justify-center py-20 gap-4 bg-white rounded-2xl border border-gray-200 shadow-md">
                    <span className="text-5xl animate-bounce">🥛</span>
                    <p className="text-blue-700 font-semibold tracking-wide">Loading…</p>
                </div>
            )}
            {!loading && error && (
                <div className="flex items-center gap-2 p-6 text-red-600 bg-white rounded-2xl border border-gray-200 shadow-md">
                    <AlertCircle className="w-5 h-5" />
                    <span>{error}</span>
                </div>
            )}
            {!loading && !error && products.length === 0 && (
                <div className="flex flex-col items-center justify-center py-20 text-gray-400 bg-white rounded-2xl border border-gray-200 shadow-md">
                    <AlertCircle className="w-10 h-10 mb-2" />
                    <p className="text-lg font-medium">No inventory data for this date.</p>
                </div>
            )}

            {/* ── Per-shift tables ─────────────────────────────────────────── */}
            {!loading && !error && shiftMeta.length > 0 && products.length > 0 && (
                <div className="space-y-6">
                    {shiftMeta.map((shift, shiftIdx) => {
                        return (
                            <div key={shift.shift_id} className="bg-white rounded-2xl border border-gray-200 shadow-md overflow-hidden">
                                {/* Shift header */}
                                <div className={clsx(
                                    'px-6 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3',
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
                                            {shift.user_names && shift.user_names.length > 0 && (
                                                <p className="text-white/80 text-sm flex items-center gap-1">
                                                    <Users className="w-3.5 h-3.5" />
                                                    {shift.user_names.join(', ')}
                                                </p>
                                            )}
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-3">
                                        {shift.is_finalized ? (
                                            <span className="bg-white/20 text-white text-xs font-semibold px-3 py-1 rounded-full">
                                                ✓ Finalized by {shift.finalized_by || 'system'}
                                            </span>
                                        ) : (
                                            <span className="bg-white/20 text-white text-xs font-semibold px-3 py-1 rounded-full">
                                                ⏳ Pending
                                            </span>
                                        )}
                                    </div>
                                </div>

                                {/* Shift table */}
                                <div className="overflow-x-auto">
                                    <table className="min-w-full text-xs border-collapse">
                                        <thead>
                                            <tr className="bg-gray-700 text-white">
                                                <th className="px-3 py-2 text-left font-semibold border border-gray-600 sticky left-0 bg-gray-700 z-10 whitespace-nowrap">
                                                    Product
                                                </th>
                                                <th className="px-3 py-2 text-center font-semibold border border-gray-600 whitespace-nowrap">
                                                    Unit
                                                </th>
                                                <th className="px-3 py-2 text-center font-semibold border border-gray-600 whitespace-nowrap bg-teal-800">
                                                    Opening
                                                </th>
                                                <th className="px-3 py-2 text-center font-semibold border border-gray-600 whitespace-nowrap">
                                                    Intake
                                                </th>
                                                {shift.has_route_return && (
                                                    <th className="px-3 py-2 text-center font-semibold border border-gray-600 whitespace-nowrap">
                                                        Route Returns
                                                    </th>
                                                )}
                                                <th className="px-3 py-2 text-center font-semibold border border-gray-600 whitespace-nowrap bg-blue-800">
                                                    Total
                                                </th>
                                                <th className="px-3 py-2 text-center font-semibold border border-gray-600 whitespace-nowrap">
                                                    {shift.is_last_shift ? 'Night Stock' : 'Remaining'}
                                                </th>
                                                <th className="px-3 py-2 text-center font-semibold border border-gray-600 whitespace-nowrap bg-orange-800">
                                                    Sold
                                                </th>
                                                <th className="px-3 py-2 text-center font-semibold border border-gray-600 whitespace-nowrap bg-purple-800">
                                                    Price (₹)
                                                </th>
                                                <th className="px-3 py-2 text-center font-semibold border border-gray-600 whitespace-nowrap bg-yellow-700">
                                                    Sales (₹)
                                                </th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {sortedCategories.map(([catName, catData]) => {
                                                const colCount = 8 + (shift.has_route_return ? 1 : 0) + 1;

                                                return (
                                                    <>
                                                        {/* Category sub-header */}
                                                        <tr key={`cat-${shiftIdx}-${catName}`} className="bg-gray-100">
                                                            <td colSpan={colCount} className="px-4 py-2 font-bold text-gray-800 uppercase tracking-wide text-xs border-l-4 border-blue-400 border-b border-gray-200">
                                                                {catName}
                                                            </td>
                                                        </tr>

                                                        {catData.products.map((product) => {
                                                            const sd = product.shifts?.[shiftIdx];
                                                            const soldQty = parseFloat(sd?.sold_qty) || 0;
                                                            const sellingPrice = parseFloat(product.selling_price) || 0;
                                                            const shiftSalesRow = soldQty * sellingPrice;

                                                            return (
                                                                <tr key={`${shiftIdx}-${product.product_id}`} className="hover:bg-gray-50">
                                                                    <td className="px-3 py-2 whitespace-nowrap font-medium text-gray-900 sticky left-0 bg-white z-[1] border-b border-gray-200">
                                                                        <span>{product.product_name}</span>
                                                                        {product.product_full_name !== product.product_name && (
                                                                            <span className="block text-xs text-gray-400">{product.product_full_name}</span>
                                                                        )}
                                                                    </td>
                                                                    <td className="px-3 py-2 text-center text-gray-500 border-b border-gray-200">
                                                                        {product.unit}
                                                                    </td>
                                                                    <td className="px-3 py-2 text-center font-bold text-teal-700 bg-teal-50 border-b border-gray-200">
                                                                        {fmt(sd?.opening)}
                                                                    </td>
                                                                    <td className="px-3 py-2 text-center text-gray-700 border-b border-gray-200">
                                                                        {fmt(sd?.intake)}
                                                                    </td>
                                                                    {shift.has_route_return && (
                                                                        <td className="px-3 py-2 text-center text-gray-700 border-b border-gray-200">
                                                                            {fmt(sd?.route_return)}
                                                                        </td>
                                                                    )}
                                                                    <td className="px-3 py-2 text-center font-semibold text-blue-700 bg-blue-50 border-b border-gray-200">
                                                                        {fmt(sd?.total_flow)}
                                                                    </td>
                                                                    <td className="px-3 py-2 text-center text-gray-600 border-b border-gray-200">
                                                                        {fmt(sd?.night_stock)}
                                                                    </td>
                                                                    <td className={clsx(
                                                                        'px-3 py-2 text-center font-bold bg-orange-50 border-b border-gray-200',
                                                                        soldQty < 0 ? 'text-red-600' : 'text-orange-700'
                                                                    )}>
                                                                        {fmt(sd?.sold_qty)}
                                                                    </td>
                                                                    <td className="px-3 py-2 text-center font-bold text-gray-700 bg-purple-50 border-b border-gray-200">
                                                                        {fmt(product.selling_price)}
                                                                    </td>
                                                                    <td className="px-3 py-2 text-center font-bold text-gray-900 bg-yellow-50 border-b border-gray-200 whitespace-nowrap">
                                                                        {currency(shiftSalesRow)}
                                                                    </td>
                                                                </tr>
                                                            );
                                                        })}
                                                    </>
                                                );
                                            })}

                                            {/* Shift total row */}
                                            {(() => {
                                                let shiftTotal = 0;
                                                products.forEach(p => {
                                                    const sd = p.shifts?.[shiftIdx];
                                                    shiftTotal += (parseFloat(sd?.sold_qty) || 0) * (parseFloat(p.selling_price) || 0);
                                                });
                                                const trailCols = 2 + (shift.has_route_return ? 1 : 0);
                                                return (
                                                    <tr className="bg-gray-700 text-white font-bold text-xs">
                                                        <td colSpan={6 + trailCols} className="px-4 py-3 text-right uppercase tracking-wide">
                                                            {shift.shift_name} Total
                                                        </td>
                                                        <td className="px-3 py-3 text-center">—</td>
                                                        <td className="px-3 py-3 text-center bg-yellow-700 whitespace-nowrap" colSpan={2}>
                                                            {currency(shiftTotal)}
                                                        </td>
                                                    </tr>
                                                );
                                            })()}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        );
                    })}

                    {/* Grand total summary card */}
                    <div className="bg-gray-800 rounded-2xl p-6 text-white">
                        <h3 className="text-lg font-bold mb-4 uppercase tracking-wide">Day Grand Total</h3>
                        <div className="flex flex-wrap gap-6">
                            {shiftMeta.map((shift, shiftIdx) => {
                                let shiftTotal = 0;
                                products.forEach(p => {
                                    const sd = p.shifts?.[shiftIdx];
                                    shiftTotal += (parseFloat(sd?.sold_qty) || 0) * (parseFloat(p.selling_price) || 0);
                                });
                                return (
                                    <div key={shift.shift_id} className="bg-white/10 rounded-xl px-5 py-3 min-w-[160px]">
                                        <p className="text-sm text-gray-300 font-medium">{shift.shift_name}</p>
                                        <p className="text-xs text-gray-400 mb-1">
                                            {shift.user_names?.join(', ') || '—'}
                                        </p>
                                        <p className="text-xl font-bold text-white">{currency(shiftTotal)}</p>
                                    </div>
                                );
                            })}
                            <div className="bg-yellow-600 rounded-xl px-5 py-3 min-w-[160px]">
                                <p className="text-sm text-yellow-100 font-medium">All Shifts Total</p>
                                <p className="text-xs text-yellow-200 mb-1">Sales</p>
                                <p className="text-xl font-bold text-white">{currency(totalSales)}</p>
                            </div>
                            <div className="bg-green-700 rounded-xl px-5 py-3 min-w-[160px]">
                                <p className="text-sm text-green-100 font-medium">All Shifts Profit</p>
                                <p className="text-xs text-green-200 mb-1">Profit</p>
                                <p className="text-xl font-bold text-white">{currency(totalProfit)}</p>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default SalespersonBreakdown;
