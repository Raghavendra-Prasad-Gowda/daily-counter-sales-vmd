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
            const res = await api.get(`/ api / reports / daily / ${date} `);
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
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 print:hidden">
                <div>
                    <h2 className="text-2xl font-bold text-gray-900">Daily Report</h2>
                    <p className="text-gray-500">View and export inventory summary</p>
                </div>

                <div className="flex items-center gap-4">
                    <div className="flex items-center space-x-2 bg-white p-2 rounded-lg border border-gray-200 shadow-sm">
                        <Calendar className="w-5 h-5 text-gray-500" />
                        <input
                            type="date"
                            value={date}
                            max={maxDate}
                            onChange={(e) => setDate(e.target.value)}
                            className="outline-none text-gray-700 font-medium"
                        />
                    </div>

                    <button
                        onClick={handlePrint}
                        className="flex items-center px-4 py-2 bg-gray-800 text-white rounded-lg hover:bg-gray-900 transition-colors"
                    >
                        <Download className="w-5 h-5 mr-2" />
                        Export / Print
                    </button>
                </div>
            </div>

            {loading ? (
                <div className="text-center py-12">Loading report...</div>
            ) : reportData && reportData.items.length > 0 ? (
                <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden print:shadow-none print:border-none">
                    <div className="p-6 border-b border-gray-200 bg-gray-50 print:bg-white">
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

                    <div className="overflow-x-auto">
                        <table className="min-w-full divide-y divide-gray-200">
                            <thead className="bg-gray-50 print:bg-gray-100">
                                <tr>
                                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Product</th>
                                    <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Total Stock</th>
                                    <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Night Stock</th>
                                    <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Remaining</th>
                                    <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Rate</th>
                                    <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase tracking-wider">Total Cost</th>
                                </tr>
                            </thead>
                            <tbody className="bg-white divide-y divide-gray-200">
                                {reportData.items.map((item, index) => (
                                    <tr key={index} className="hover:bg-gray-50 print:hover:bg-transparent">
                                        <td className="px-4 py-2 whitespace-nowrap text-sm font-medium text-gray-900">
                                            {item.productName}
                                        </td>
                                        <td className="px-4 py-2 whitespace-nowrap text-sm text-gray-500 text-right">
                                            {item.total_stock.toFixed(2)}
                                        </td>
                                        <td className="px-4 py-2 whitespace-nowrap text-sm text-gray-500 text-right">
                                            {item.night_stock}
                                        </td>
                                        <td className={clsx(
                                            "px-4 py-2 whitespace-nowrap text-sm font-medium text-right",
                                            item.remaining < 0 ? "text-red-600" : "text-green-600"
                                        )}>
                                            {item.remaining.toFixed(2)}
                                        </td>
                                        <td className="px-4 py-2 whitespace-nowrap text-sm text-gray-500 text-right">
                                            ₹{item.purchase_price}
                                        </td>
                                        <td className="px-4 py-2 whitespace-nowrap text-sm font-bold text-gray-900 text-right">
                                            {item.total_cost.toLocaleString('en-IN', { style: 'currency', currency: 'INR' })}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                            <tfoot className="bg-gray-100 font-bold print:bg-gray-200">
                                <tr>
                                    <td colSpan={5} className="px-4 py-3 text-right text-gray-900">Grand Total:</td>
                                    <td className="px-4 py-3 text-right text-blue-700 text-lg">
                                        {reportData.totalAmount.toLocaleString('en-IN', { style: 'currency', currency: 'INR' })}
                                    </td>
                                </tr>
                            </tfoot>
                        </table>
                    </div>
                </div>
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
