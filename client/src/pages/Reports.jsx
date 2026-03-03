import React, { useState, useEffect } from 'react';
import api from '../api/axios';
import { Calendar, Download, FileText } from 'lucide-react';
import clsx from 'clsx';

import { getIndiaDate } from '../utils/dateUtils';

const Reports = () => {
    const [fromDate, setFromDate] = useState(getIndiaDate());
    const [toDate, setToDate] = useState(getIndiaDate());
    const [maxDate] = useState(getIndiaDate());
    const [reportData, setReportData] = useState(null);
    const [loading, setLoading] = useState(false);

    const isSingleDay = fromDate === toDate;

    const fetchReport = async () => {
        setLoading(true);
        try {
            let res;
            if (isSingleDay) {
                res = await api.get(`/api/reports/daily/${fromDate}`);
            } else {
                res = await api.get(`/api/reports/daily/${fromDate}/${toDate}`);
            }
            setReportData(res.data);
        } catch (error) {
            console.error(error);
            setReportData(null);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchReport();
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

    return (
        <div className="space-y-6">
            {/* Header - Sticky */}
            <div className="bg-slate-50/80 backdrop-blur-sm rounded-xl shadow-sm border border-slate-200 p-6 flex flex-col items-center gap-6 print:hidden">
                <div className="flex flex-col items-center gap-2">
                    <h2 className="text-3xl font-extrabold text-gray-900">
                        Daily Report
                    </h2>
                </div>
            </div>

            {/* Date Selector - Sticky */}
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
                <div className="text-center py-12">Loading report...</div>
            ) : reportData && reportData.items.length > 0 ? (
                <>
                    {/* Daily Sales Summary Box */}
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

                    {/* Table */}
                    <div className="bg-white rounded-2xl shadow-md border border-gray-200 overflow-hidden print:shadow-none print:border-none">
                        <div className="overflow-x-auto">
                            <table className="min-w-full divide-y divide-gray-200 border border-gray-300">
                                <thead className="bg-blue-50 border-b border-blue-100">
                                    <tr>
                                        <th className="px-4 py-3 text-center text-sm font-bold text-blue-800 uppercase tracking-wide border border-gray-300">Product</th>
                                        <th className="px-4 py-3 text-center text-sm font-bold text-blue-800 uppercase tracking-wide border border-gray-300">Total Stock</th>
                                        <th className="px-4 py-3 text-center text-sm font-bold text-blue-800 uppercase tracking-wide border border-gray-300">Night Stock</th>
                                        <th className="px-4 py-3 text-center text-sm font-bold text-blue-800 uppercase tracking-wide border border-gray-300">Remaining</th>
                                        <th className="px-4 py-3 text-center text-sm font-bold text-blue-800 uppercase tracking-wide border border-gray-300">Rate</th>
                                        <th className="px-4 py-3 text-center text-sm font-bold text-blue-800 uppercase tracking-wide border border-gray-300">Total Sales</th>
                                    </tr>
                                </thead>
                                <tbody className="bg-white divide-y divide-gray-200">
                                    {Object.entries(reportData.items.reduce((acc, item) => {
                                        const category = item.category || 'Uncategorized';
                                        if (!acc[category]) acc[category] = [];
                                        acc[category].push(item);
                                        return acc;
                                    }, {})).map(([category, items]) => {
                                        // Filter out rows where all values are zero
                                        const nonZeroItems = items.filter(item => {
                                            const totalStock = parseFloat(item.total_stock) || 0;
                                            const nightStock = parseFloat(item.night_stock) || 0;
                                            const remaining = parseFloat(item.remaining) || 0;
                                            const totalSales = parseFloat(item.total_sales) || 0;
                                            return totalStock !== 0 || nightStock !== 0 || remaining !== 0 || totalSales !== 0;
                                        });

                                        // Skip category entirely if no non-zero items
                                        if (nonZeroItems.length === 0) return null;

                                        return (
                                            <React.Fragment key={category}>
                                                <tr className="bg-gray-100 border-l-4 border-blue-500">
                                                    <td colSpan={6} className="px-4 py-2 text-sm font-bold text-gray-800 uppercase tracking-wide border border-gray-300">
                                                        {category}
                                                    </td>
                                                </tr>
                                                {nonZeroItems.map((item, index) => (
                                                    <tr key={index} className="hover:bg-gray-50 print:hover:bg-transparent">
                                                        <td className="px-4 py-2 whitespace-nowrap text-sm font-medium text-gray-900 text-center border border-gray-300">
                                                            {item.productName}
                                                        </td>
                                                        <td className="px-4 py-2 whitespace-nowrap text-sm text-gray-500 text-center border border-gray-300">
                                                            {item.total_stock.toFixed(2)}
                                                        </td>
                                                        <td className="px-4 py-2 whitespace-nowrap text-sm text-gray-500 text-center border border-gray-300">
                                                            {item.night_stock}
                                                        </td>
                                                        <td className={clsx(
                                                            "px-4 py-2 whitespace-nowrap text-sm font-medium text-center border border-gray-300",
                                                            item.remaining < 0 ? "text-red-600" : "text-green-600"
                                                        )}>
                                                            {item.remaining.toFixed(2)}
                                                        </td>
                                                        <td className="px-4 py-2 whitespace-nowrap text-sm text-gray-500 text-center border border-gray-300">
                                                            ₹{item.selling_price}
                                                        </td>
                                                        <td className="px-4 py-2 whitespace-nowrap text-sm font-bold text-gray-900 text-center border border-gray-300">
                                                            {item.total_sales.toLocaleString('en-IN', { style: 'currency', currency: 'INR' })}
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
