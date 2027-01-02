import { useState, useEffect, useCallback } from 'react';
import api from '../api/axios';
import { useLatestRequest } from '../utils/useLatestRequest';
import { Calendar, AlertCircle } from 'lucide-react';
import { getIndiaDate } from '../utils/dateUtils';
import PageHeader from '../components/PageHeader';
import { errorMessage } from '../utils/apiError';
import ShiftStatusBar from '../components/aggregated/ShiftStatusBar';
import DayTotals from '../components/aggregated/DayTotals';
import SummaryTable from '../components/aggregated/SummaryTable';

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

    const startRequest = useLatestRequest();

    const fetchData = useCallback(async (date) => {
        const isLatest = startRequest();
        setLoading(true);
        setError(null);
        try {
            const res = await api.get(`/api/inventory/daily/${date}/aggregate`);
            if (!isLatest()) return;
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
            if (!isLatest()) return;
            setError(errorMessage(err, 'Failed to load aggregated inventory.'));
            setShiftMeta([]);
            setProducts([]);
        } finally {
            if (isLatest()) setLoading(false);
        }
    }, [startRequest]);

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

    return (
        <div className="space-y-6">
            {/* ── Page header ─────────────────────────────────────────────── */}
            <PageHeader title="Daily Sales Summary" subtitle="Full-day totals across all shifts" />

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
                                onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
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

            {!loading && products.length > 0 && (
                <DayTotals shifts={shiftSalesList} totalSales={totalSales} totalProfit={totalProfit} />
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
                    <SummaryTable categories={sortedCategories} collapsed={collapsedCategories} onToggle={toggleCategory}
                        onExpandAll={expandAll} onCollapseAll={collapseAll} allFinalized={allShiftsFinalized} totals={{
                            received: totalStockReceived, sold: totalSoldQty, remaining: totalRemainingStock,
                            sales: totalSales, profit: totalProfit,
                        }} />
                )}
            </div>
        </div>
    );
};

export default AggregatedInventory;
