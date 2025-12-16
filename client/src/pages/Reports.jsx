import { useState, useEffect } from 'react';
import api from '../api/axios';
import { Calendar, Download, FileText } from 'lucide-react';
import clsx from 'clsx';

// Helper function to get current date in India/Chennai timezone
const getIndiaDate = () => {
    const now = new Date();
    // Get the date string in India timezone
    const indiaDateString = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
    return indiaDateString; // Returns YYYY-MM-DD format
};

const Reports = () => {
    const [date, setDate] = useState(getIndiaDate());
    const [maxDate] = useState(getIndiaDate());
    const [reportData, setReportData] = useState(null);
    const [loading, setLoading] = useState(false);

    const fetchReport = async () => {
        setLoading(true);
        try {
            const res = await api.get(`/api/reports/daily/${date}`);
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
    }, [date]);

    const handlePrint = () => {
        window.print();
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
                <div className="flex flex-col md:flex-row md:items-center gap-4 w-full md:w-auto">
                    <div className="flex items-center gap-4">
                        <span className="text-sm font-medium text-gray-600">Select Date:</span>
                        <div className="flex items-center space-x-2 bg-white px-3 py-2 rounded-lg border border-gray-200 shadow-sm">
                            <input
                                type="date"
                                value={date}
                                max={maxDate}
                                onChange={(e) => setDate(e.target.value)}
                                className="outline-none text-gray-700 font-medium"
                            />
                        </div>
                    </div>

                    <div className="flex items-center gap-2 p-1.5 bg-blue-50/80 rounded-full px-4 border border-blue-100">
                        <span className="text-sm font-medium text-blue-600">Summary for</span>
                        <span className="text-sm font-bold text-blue-800">{new Date(date).toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</span>
                    </div>

                    <div className="h-8 w-px bg-gray-300 hidden md:block"></div>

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
                    {/* Daily Sales Summary Box - Sticky and Separate */}
                    <div className="bg-gradient-to-r from-blue-50 to-indigo-50 rounded-xl shadow-md border border-blue-200 p-6 print:static print:bg-white print:shadow-none print:border-gray-200">
                        <div className="flex justify-between items-center">
                            <div>
                                <h3 className="text-xl font-bold text-gray-900">Daily Sales Summary</h3>
                                <p className="text-gray-500">{new Date(date).toLocaleDateString('en-IN', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</p>
                            </div>
                            <div className="text-right">
                                <p className="text-sm text-gray-500">Total Amount</p>
                                <p className="text-2xl font-bold text-blue-600">
                                    {reportData.totalAmount.toLocaleString('en-IN', { style: 'currency', currency: 'INR' })}
                                </p>
                            </div>
                        </div>
                    </div>

                    {/* Table - Separate */}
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
                                    }, {})).map(([category, items]) => (
                                        <div key={category} style={{ display: 'contents' }}>
                                            <tr className="bg-gray-100 border-l-4 border-blue-500">
                                                <td colSpan={6} className="px-4 py-2 text-sm font-bold text-gray-800 uppercase tracking-wide border border-gray-300">
                                                    {category}
                                                </td>
                                            </tr>
                                            {items.map((item, index) => (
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
                                        </div>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </>
            ) : (
                <div className="text-center py-12 bg-white rounded-xl border border-gray-200 border-dashed">
                    <FileText className="w-12 h-12 text-gray-300 mx-auto mb-4" />
                    <h3 className="text-lg font-medium text-gray-900">No Data Available</h3>
                    <p className="text-gray-500 mt-2">No inventory entries found for this date.</p>
                </div>
            )}
        </div>
    );
};

export default Reports;
