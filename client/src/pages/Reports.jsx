import React, { useState, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import api from '../api/axios';
import { Calendar, Download, FileText } from 'lucide-react';
import clsx from 'clsx';
import Notification from '../components/Notification';

import { getIndiaDate } from '../utils/dateUtils';

const Reports = () => {
    const [searchParams] = useSearchParams();
    const initialDate = searchParams.get('date') || getIndiaDate();

    const [fromDate, setFromDate] = useState(initialDate);
    const [toDate, setToDate] = useState(initialDate);
    const [maxDate] = useState(getIndiaDate());
    const [reportData, setReportData] = useState(null);
    const [loading, setLoading] = useState(false);
    const [notification, setNotification] = useState(null);
    const abortRef = useRef(null);

    const isSingleDay = fromDate === toDate;

    useEffect(() => {
        // Cancel any in-flight request from a previous date selection
        if (abortRef.current) abortRef.current.abort();
        const controller = new AbortController();
        abortRef.current = controller;

        const fetchReport = async () => {
            setLoading(true);
            try {
                const url = isSingleDay
                    ? `/api/reports/daily/${fromDate}`
                    : `/api/reports/daily/${fromDate}/${toDate}`;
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
    }, [fromDate, toDate]);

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

                    <div className="h-8 w-px bg-gray-300 hidden lg:block"></div>

                    <button
                        onClick={handlePrint}
                        className="flex items-center px-4 py-2 bg-gray-800 text-white rounded-lg hover:bg-gray-900 transition-colors shadow-sm font-medium"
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
                        <div className="flex justify-between items-center">
                            <div>
                                <h3 className="text-xl font-bold text-gray-900">
                                    {isSingleDay ? 'Daily Sales Summary' : 'Sales Summary'}
                                </h3>
                                <p className="text-gray-500">{getDateLabel()}</p>
                            </div>
                            <div className="text-right">
                                <p className="text-sm text-gray-500">Total Amount</p>
                                <p className="text-2xl font-bold text-blue-600">
                                    {reportData.totalAmount.toLocaleString('en-IN', { style: 'currency', currency: 'INR' })}
                                </p>
                            </div>
                        </div>
                    </div>

                    {/* Table - Same columns as Daily Counter Sales */}
                    <div className="bg-white rounded-2xl shadow-md border border-gray-200 overflow-hidden print:shadow-none print:rounded-none">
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
                                    </tr>
                                </thead>
                                <tbody className="bg-white">
                                    {getGroupedItems().map((categoryGroup) => {
                                        // Filter out zero-value rows
                                        const nonZeroItems = categoryGroup.items.filter(item => {
                                            const totalFlow = parseFloat(item.total_flow) || 0;
                                            const nightStock = parseFloat(item.night_stock) || 0;
                                            const soldQty = parseFloat(item.sold_qty) || 0;
                                            const totalSales = parseFloat(item.total_sales) || 0;
                                            return totalFlow !== 0 || nightStock !== 0 || soldQty !== 0 || totalSales !== 0;
                                        });

                                        if (nonZeroItems.length === 0) return null;

                                        // Calculate category total sales
                                        const categorySales = nonZeroItems.reduce((sum, item) => sum + (parseFloat(item.total_sales) || 0), 0);

                                        return (
                                            <React.Fragment key={categoryGroup.name}>
                                                {/* Category Header - matching Daily Counter Sales style */}
                                                <tr>
                                                    <td colSpan={11} className="px-3 py-2 bg-slate-100 border border-gray-300 font-bold">
                                                        <div className="flex items-center justify-between">
                                                            <div className="flex items-center gap-2">
                                                                 <span className="text-sm font-bold text-gray-800 uppercase tracking-wide">
                                                                    {categoryGroup.name}
                                                                </span>
                                                                <span className="text-xs text-gray-500 font-medium">
                                                                    {nonZeroItems.length} ITEMS
                                                                </span>
                                                            </div>
                                                            <span className="text-xs font-bold text-blue-700">
                                                                SALES: ₹{categorySales.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                                                            </span>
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
                                                            {parseFloat(item.stock_5am) || ''}
                                                        </td>
                                                        <td className="px-1 py-2 text-center text-sm text-gray-700 border border-gray-200">
                                                            {parseFloat(item.stock_12pm) || ''}
                                                        </td>
                                                        <td className="px-1 py-2 text-center text-sm text-gray-700 border border-gray-200">
                                                            {parseFloat(item.stock_3pm) || ''}
                                                        </td>
                                                        <td className="px-1 py-2 text-center text-sm text-gray-700 border border-gray-200">
                                                            {parseFloat(item.route_return) || ''}
                                                        </td>
                                                        <td className="px-1 py-2 text-center text-sm font-medium text-blue-700 bg-blue-50/50 border border-gray-200">
                                                            {item.total_flow.toFixed(2)}
                                                        </td>
                                                        <td className="px-1 py-2 text-center text-sm text-gray-700 border border-gray-200">
                                                            {parseFloat(item.night_stock) || ''}
                                                        </td>
                                                        <td className={clsx(
                                                            "px-1 py-2 text-center text-sm font-bold border border-gray-200",
                                                            item.sold_qty < 0 ? "text-red-700 bg-red-50" : "text-green-700 bg-green-50"
                                                        )}>
                                                            {item.sold_qty.toFixed(2)}
                                                        </td>
                                                        <td className="px-1 py-2 text-center text-sm text-gray-600 border border-gray-200">
                                                            {item.price.toFixed(2)}
                                                        </td>
                                                        <td className="px-1 py-2 text-center text-sm font-bold text-gray-900 border border-gray-200">
                                                            ₹{item.total_sales.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                                                        </td>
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
