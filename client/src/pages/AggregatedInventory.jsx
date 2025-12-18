import { useState } from 'react';
import InventoryForm from '../components/InventoryForm';
import { Calendar, IndianRupee, TrendingUp } from 'lucide-react';
import { getIndiaDate } from '../utils/dateUtils';

const AggregatedInventory = () => {
    const [selectedDate, setSelectedDate] = useState(getIndiaDate());
    const [totals, setTotals] = useState({ amount: 0, profit: 0 });

    return (
        <div className="space-y-6">
            {/* Header - Sticky */}
            <div className="bg-slate-50/80 backdrop-blur-sm rounded-xl shadow-sm border border-slate-200 p-6 flex flex-col items-center gap-6">
                <div className="flex flex-col items-center gap-2">
                    <h2 className="text-3xl font-extrabold text-gray-900">
                        Aggregated Inventory
                    </h2>
                </div>
            </div>

            {/* Date Bar - Sticky */}
            <div className="bg-slate-50/80 backdrop-blur-sm rounded-xl shadow-sm border border-slate-200 p-6 flex flex-col items-start gap-6">
                <div className="flex flex-col md:flex-row md:items-center gap-6 w-full md:w-auto">
                    <div className="flex items-center gap-4">
                        <span className="text-sm font-medium text-gray-600">Select Date:</span>
                        <div className="flex items-center space-x-2 bg-white px-3 py-2 rounded-lg border border-gray-200 shadow-sm">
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
                        <span className="text-sm font-bold text-blue-800">{new Date(selectedDate).toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</span>
                    </div>
                </div>
            </div>

            {/* Table Container - Separate Box */}
            <div className="bg-white rounded-2xl border border-gray-200 shadow-md p-6">
                <InventoryForm
                    date={selectedDate}
                    isAggregated={true}
                    onTotalCalculated={setTotals}
                    renderActionsInBar={true}
                    dailyTotal={totals.amount}
                    aggregatedProfit={totals.profit}
                />
            </div>
        </div>
    );
};

export default AggregatedInventory;
