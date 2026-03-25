import React, { useState, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import api from '../api/axios';
import { useAuth } from '../context/AuthContext';
import { Calendar, Download, FileText, User, TrendingUp } from 'lucide-react';
import clsx from 'clsx';
import Notification from '../components/Notification';

import { getIndiaDate } from '../utils/dateUtils';

const Reports = () => {
    const { user } = useAuth();
    const isAdmin = user?.role === 'admin';

    const [searchParams] = useSearchParams();
    const initialDate = searchParams.get('date') || getIndiaDate();

    const [fromDate, setFromDate] = useState(initialDate);
    const [toDate, setToDate] = useState(initialDate);
    const [maxDate] = useState(getIndiaDate());
    const [reportData, setReportData] = useState(null);
    const [loading, setLoading] = useState(false);
    const [notification, setNotification] = useState(null);
    const abortRef = useRef(null);

    // Salesperson filter (admin only)
    const [users, setUsers] = useState([]);
    const [selectedUserId, setSelectedUserId] = useState('');

    const isSingleDay = fromDate === toDate;

    // Load salesperson list for admin filter
    useEffect(() => {
        if (!isAdmin) return;
        api.get('/api/users')
            .then(res => setUsers((res.data || []).filter(u => u.role !== 'admin')))
            .catch(() => setUsers([]));
    }, [isAdmin]);

    useEffect(() => {
        // Cancel any in-flight request from a previous date selection
        if (abortRef.current) abortRef.current.abort();
        const controller = new AbortController();
        abortRef.current = controller;

        const fetchReport = async () => {
            setLoading(true);
            try {
                const userParam = isAdmin && selectedUserId ? `?userId=${selectedUserId}` : '';
                const url = isSingleDay
                    ? `/api/reports/daily/${fromDate}${userParam}`
                    : `/api/reports/daily/${fromDate}/${toDate}${userParam}`;
                const res = await api.get(url, { signal: controller.signal });
                setReportData(res.data);
            } catch (error) {
                if (error.name !== 'CanceledError' && error.name !== 'AbortError') {
                    setReportData(null);
                    setNotification({ type: 'error', message: 'Failed to load report. Please try again.' });
                }
            } finally {
                setLoading(false);
            }
        };

        fetchReport();
        return () => controller.abort();
    }, [fromDate, toDate, selectedUserId]);

    // Ensure fromDate is not after toDate
    const handleFromDateChange = (newFrom) => {
        setFromDate(newFrom);
        if (newFrom > toDate) {
            setToDate(newFrom);
        }
    };

    const handleToDateChange = (newTo) => {
        setToDate(newTo);
        if (newTo < fromDate) {
            setFromDate(newTo);
        }
    };

    const handlePrint = () => {
        window.print();
    };

    // Format the date range label
    const getDateLabel = () => {
        if (isSingleDay) {
            return new Date(fromDate).toLocaleDateString('en-IN', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
        }
        const from = new Date(fromDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
        const to = new Date(toDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
        return `${from} — ${to} (${reportData?.days || '...'} days)`;
    };

    // Group items by category, preserving the display_order from API
    const getGroupedItems = () => {
        if (!reportData?.items) return [];

        const categoryMap = {};
        reportData.items.forEach(item => {
            const cat = item.category || 'Uncategorized';
            if (!categoryMap[cat]) {
                categoryMap[cat] = {
                    name: cat,
                    display_order: item.category_display_order ?? 999,
                    items: []
                };
            }
            categoryMap[cat].items.push(item);
        });

        // Sort categories by display_order
        const sortedCategories = Object.values(categoryMap).sort((a, b) => a.display_order - b.display_order);

        // Sort items within each category by product display_order
        sortedCategories.forEach(cat => {
            cat.items.sort((a, b) => (a.product_display_order ?? 999) - (b.product_display_order ?? 999));
        });

        return sortedCategories;
    };

    return (
        <div className="space-y-6">
            {notification && (
                <Notification
                    type={notification.type}
                    message={notification.message}
                    onClose={() => setNotification(null)}
                />
            )}
            {/* Header */}
            <div className="bg-slate-50/80 backdrop-blur-sm rounded-xl shadow-sm border border-slate-200 p-6 flex flex-col items-center gap-6 print:hidden">
                <div className="flex flex-col items-center gap-2">
                    <h2 className="text-3xl font-extrabold text-gray-900">
                        Daily Report
                    </h2>
                </div>
            </div>

            {/* Date Selector */}
            <div className="bg-slate-50/80 backdrop-blur-sm rounded-xl shadow-sm border border-slate-200 p-6 flex flex-col items-start gap-6 print:hidden">
                <div className="flex flex-col lg:flex-row lg:items-center gap-4 w-full">
                    {/* Date Range Inputs */}
                    <div className="flex flex-wrap items-center gap-3">
                        <div className="flex items-center gap-2">
                            <span className="text-sm font-medium text-gray-600">From:</span>
                            <div className="flex items-center bg-white px-3 py-2 rounded-lg border border-gray-200 shadow-sm">
                                <input
                                    type="date"
                                    value={fromDate}
                                    max={maxDate}
                                    onChange={(e) => handleFromDateChange(e.target.value)}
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
                                    onChange={(e) => handleToDateChange(e.target.value)}
                                    className="outline-none text-gray-700 font-medium"
                                />
                            </div>
                        </div>
                    </div>

                    <div className="flex items-center gap-2 p-1.5 bg-blue-50/80 rounded-full px-4 border border-blue-100">
                        <span className="text-sm font-medium text-blue-600">
                            {isSingleDay ? 'Summary for' : 'Report for'}
                        </span>
                        <span className="text-sm font-bold text-blue-800">{getDateLabel()}</span>
                    </div>

                    {/* Salesperson filter (admin only) */}
                    {isAdmin && users.length > 0 && (
                        <>
                            <div className="h-8 w-px bg-gray-300 hidden lg:block"></div>
                            <div className="flex items-center gap-2">
                                <User className="w-4 h-4 text-gray-500" />
                                <span className="text-sm font-medium text-gray-600">Salesperson:</span>
                                <select
                                    value={selectedUserId}
                                    onChange={(e) => setSelectedUserId(e.target.value)}
                                    className="bg-white px-3 py-2 rounded-lg border border-gray-200 shadow-sm text-sm text-gray-700 outline-none focus:ring-2 focus:ring-blue-500"
                                >
                                    <option value="">All Salespersons</option>
                                    {users.map(u => (
                                        <option key={u.id} value={u.id}>
                                            {u.username}{u.shift ? ` (${u.shift.name})` : ''}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        </>
                    )}

                    <div className="h-8 w-px bg-gray-300 hidden lg:block"></div>

                    <button
                        onClick={handlePrint}
                        className="flex items-center px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors font-medium"
                    >
                        <Download className="w-4 h-4 mr-2" />
                        Export / Print
                    </button>
                </div>
            </div>

            {loading ? (
                <div className="flex flex-col items-center justify-center py-16 gap-4">
                    <span className="text-5xl animate-bounce">🥛</span>
                    <p className="text-blue-700 font-semibold tracking-wide">Loading report…</p>
                </div>
            ) : reportData && reportData.items.length > 0 ? (
                <>
                    {/* Sales Summary Box */}
                    <div className="bg-gradient-to-r from-blue-50 to-indigo-50 rounded-xl shadow-md border border-blue-200 p-6 print:static print:bg-white print:shadow-none print:border-gray-200">
                        <div className="flex flex-wrap justify-between items-center gap-4">
                            <div>
                                <h3 className="text-xl font-bold text-gray-900">
                                    {isSingleDay ? 'Daily Sales Summary' : 'Sales Summary'}
                                </h3>
                                <p className="text-gray-500">{getDateLabel()}</p>
                                {isAdmin && selectedUserId && (
                                    <p className="text-sm text-blue-600 font-medium mt-1">
                                        {users.find(u => String(u.id) === String(selectedUserId))?.username || 'Selected Salesperson'}
                                    </p>
                                )}
                            </div>
                            <div className="flex flex-wrap gap-6">
                                <div className="text-right">
                                    <p className="text-sm text-gray-500">Total Sales</p>
                                    <p className="text-2xl font-bold text-blue-600">
                                        {reportData.totalAmount.toLocaleString('en-IN', { style: 'currency', currency: 'INR' })}
                                    </p>
                                </div>
                                {reportData.totalProfit !== undefined && (
                                    <div className="text-right">
                                        <p className="text-sm text-gray-500 flex items-center justify-end gap-1">
                                            <TrendingUp className="w-3.5 h-3.5" /> Total Profit
                                        </p>
                                        <p className={clsx('text-2xl font-bold', reportData.totalProfit >= 0 ? 'text-green-600' : 'text-red-600')}>
                                            {reportData.totalProfit.toLocaleString('en-IN', { style: 'currency', currency: 'INR' })}
                                        </p>
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>

                    {/* Table - Same columns as Daily Counter Sales */}
                    <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden print:shadow-none print:rounded-none">
                        <div className="overflow-x-auto">
                            <table className="min-w-full text-sm border-collapse">
                                <thead>
                                    <tr>
                                        <th className="px-2 py-2 text-center font-bold text-blue-800 bg-blue-50 w-36 text-xs uppercase tracking-wide border border-gray-300">Product</th>
                                        <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border border-gray-300">Opening<br />Stock</th>
                                        <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border border-gray-300">5 AM</th>
                                        <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border border-gray-300">12 PM</th>
                                        <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border border-gray-300">3 PM</th>
                                        <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border border-gray-300">Returns</th>
                                        <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border border-gray-300">Total</th>
                                        <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border border-gray-300">Night<br />Stock</th>
                                        <th className="px-1 py-2 text-center font-bold text-green-800 bg-green-50 text-xs uppercase tracking-wide border border-gray-300 whitespace-nowrap">Sold<br />Qty</th>
                                        <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 text-xs uppercase tracking-wide border border-gray-300">Price<br />(₹)</th>
                                        <th className="px-1 py-2 text-center font-bold text-blue-800 bg-blue-50 w-24 text-xs uppercase tracking-wide border border-gray-300">Sales<br />(₹)</th>
                                        {reportData.totalProfit !== undefined && (
                                            <th className="px-1 py-2 text-center font-bold text-green-800 bg-green-50 w-24 text-xs uppercase tracking-wide border border-gray-300">Profit<br />(₹)</th>
                                        )}
                                    </tr>
                                </thead>
                                <tbody className="bg-white">
                                    {getGroupedItems().map((categoryGroup) => {
                                        const hasProfit = reportData.totalProfit !== undefined;
                                        const colSpan = 11 + (hasProfit ? 1 : 0);

                                        // Filter out zero-value rows
                                        const nonZeroItems = categoryGroup.items.filter(item => {
                                            const totalFlow = parseFloat(item.total_flow) || 0;
                                            const nightStock = parseFloat(item.night_stock) || 0;
                                            const soldQty = parseFloat(item.sold_qty) || 0;
                                            const totalSales = parseFloat(item.total_sales) || 0;
                                            return totalFlow !== 0 || nightStock !== 0 || soldQty !== 0 || totalSales !== 0;
                                        });

                                        if (nonZeroItems.length === 0) return null;

                                        // Calculate category totals
                                        const categorySales = nonZeroItems.reduce((sum, item) => sum + (parseFloat(item.total_sales) || 0), 0);
                                        const categoryProfit = hasProfit
                                            ? nonZeroItems.reduce((sum, item) => sum + (parseFloat(item.total_profit) || 0), 0)
                                            : null;

                                        return (
                                            <React.Fragment key={categoryGroup.name}>
                                                {/* Category Header - matching Daily Counter Sales style */}
                                                <tr>
                                                    <td colSpan={colSpan} className="px-3 py-2 bg-gray-100 border border-gray-300 font-bold">
                                                        <div className="flex items-center justify-between">
                                                            <div className="flex items-center gap-2">
                                                                 <span className="text-sm font-bold text-gray-800 uppercase tracking-wide">
                                                                    {categoryGroup.name}
                                                                </span>
                                                                <span className="text-xs text-gray-500 font-medium">
                                                                    {nonZeroItems.length} ITEMS
                                                                </span>
                                                            </div>
                                                            <div className="flex items-center gap-3">
                                                                <span className="text-xs font-bold text-blue-700">
                                                                    SALES: ₹{categorySales.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                                                                </span>
                                                                {categoryProfit !== null && (
                                                                    <span className={clsx('text-xs font-bold', categoryProfit >= 0 ? 'text-green-700' : 'text-red-600')}>
                                                                        PROFIT: ₹{categoryProfit.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                                                                    </span>
                                                                )}
                                                            </div>
                                                        </div>
                                                    </td>
                                                </tr>

                                                {/* Product Rows */}
                                                {nonZeroItems.map((item, index) => (
                                                    <tr key={index} className="hover:bg-gray-50 print:hover:bg-transparent">
                                                        <td className="px-2 py-2 border border-gray-200">
                                                            <div className="text-center">
                                                                <span className="text-sm font-medium text-gray-900">{item.productType || item.productName}</span>
                                                                {item.unit && (
                                                                    <span className="block text-xs text-gray-400">{item.unit}</span>
                                                                )}
                                                            </div>
                                                        </td>
                                                        <td className="px-1 py-2 text-center text-sm text-gray-600 bg-amber-50/60 border border-gray-200">
                                                            {item.opening_stock !== null && item.opening_stock !== undefined
                                                                ? parseFloat(item.opening_stock).toFixed(2)
                                                                : '—'}
                                                        </td>
                                                        <td className="px-1 py-2 text-center text-sm text-gray-700 border border-gray-200">
                                                            {parseFloat(item.stock_5am) || '—'}
                                                        </td>
                                                        <td className="px-1 py-2 text-center text-sm text-gray-700 border border-gray-200">
                                                            {parseFloat(item.stock_12pm) || '—'}
                                                        </td>
                                                        <td className="px-1 py-2 text-center text-sm text-gray-700 border border-gray-200">
                                                            {parseFloat(item.stock_3pm) || '—'}
                                                        </td>
                                                        <td className="px-1 py-2 text-center text-sm text-gray-700 border border-gray-200">
                                                            {parseFloat(item.route_return) || '—'}
                                                        </td>
                                                        <td className="px-1 py-2 text-center text-sm font-medium text-blue-700 bg-blue-50/50 border border-gray-200">
                                                            {item.total_flow != null ? item.total_flow.toFixed(2) : '—'}
                                                        </td>
                                                        <td className="px-1 py-2 text-center text-sm text-gray-700 border border-gray-200">
                                                            {parseFloat(item.night_stock) || '—'}
                                                        </td>
                                                        <td className={clsx(
                                                            "px-1 py-2 text-center text-sm font-bold border border-gray-200",
                                                            item.sold_qty != null && item.sold_qty < 0 ? "text-red-700 bg-red-50" : "text-green-700 bg-green-50"
                                                        )}>
                                                            {item.sold_qty != null ? item.sold_qty.toFixed(2) : '—'}
                                                        </td>
                                                        <td className="px-1 py-2 text-center text-sm text-gray-600 border border-gray-200">
                                                            {item.price != null ? item.price.toFixed(2) : '—'}
                                                        </td>
                                                        <td className="px-1 py-2 text-center text-sm font-bold text-gray-900 border border-gray-200">
                                                            ₹{item.total_sales.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                                                        </td>
                                                        {hasProfit && (
                                                            <td className={clsx(
                                                                'px-1 py-2 text-center text-sm font-bold border border-gray-200',
                                                                (item.total_profit || 0) >= 0 ? 'text-green-700 bg-green-50' : 'text-red-600 bg-red-50'
                                                            )}>
                                                                ₹{(item.total_profit || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                                                            </td>
                                                        )}
                                                    </tr>
                                                ))}
                                            </React.Fragment>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </>
            ) : (
                <div className="text-center py-12 bg-white rounded-xl border border-gray-200 border-dashed">
                    <FileText className="w-12 h-12 text-gray-300 mx-auto mb-4" />
                    <h3 className="text-lg font-medium text-gray-900">No Data Available</h3>
                    <p className="text-gray-500 mt-2">No inventory entries found for {isSingleDay ? 'this date' : 'this date range'}.</p>
                </div>
            )}
        </div>
    );
};

export default Reports;

/* Print styles - add to your global CSS or index.css if not already present */
