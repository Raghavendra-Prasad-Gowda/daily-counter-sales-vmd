import { useState } from 'react';
import InventoryForm from '../components/InventoryForm';
import { Calendar, IndianRupee, TrendingUp } from 'lucide-react';

const AggregatedInventory = () => {
    const [selectedDate, setSelectedDate] = useState(new Date().toISOString().split('T')[0]);
    const [totals, setTotals] = useState({ amount: 0, profit: 0 });

    return (
        <div className="space-y-6">
            <div className="bg-slate-50/80 backdrop-blur-sm rounded-xl shadow-sm border border-slate-200 p-6 flex flex-col items-center gap-6">
                <div className="flex flex-col items-center gap-2">
                    <h2 className="text-3xl font-extrabold text-gray-900">
                        Aggregated Inventory
                    </h2>
                </div>
            </div>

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

            <div className="bg-gradient-to-b from-white to-blue-50/50 rounded-2xl border border-blue-100 shadow-md p-6 space-y-6">
                <div className="flex gap-4">
                    <div className="flex items-center gap-4 bg-gradient-to-r from-blue-600 to-indigo-600 px-6 py-3 rounded-xl shadow-lg text-white transform transition-all hover:scale-105 duration-300">
                        <div className="p-2 bg-white/20 rounded-lg backdrop-blur-sm">
                            <IndianRupee className="w-6 h-6 text-white" />
                        </div>
                        <div>
                            <p className="text-xs font-medium text-blue-100 uppercase tracking-widest">Total Sales</p>
                            <p className="text-2xl font-bold tracking-tight">
                                {totals.amount.toLocaleString('en-IN', { style: 'currency', currency: 'INR' }).replace('₹', '')}
                            </p>
                        </div>
                    </div>

                    <div className="flex items-center gap-4 bg-gradient-to-r from-green-600 to-emerald-600 px-6 py-3 rounded-xl shadow-lg text-white transform transition-all hover:scale-105 duration-300">
                        <div className="p-2 bg-white/20 rounded-lg backdrop-blur-sm">
                            <TrendingUp className="w-6 h-6 text-white" />
                        </div>
                        <div>
                            <p className="text-xs font-medium text-green-100 uppercase tracking-widest">Total Profit</p>
                            <p className="text-2xl font-bold tracking-tight">
                                {totals.profit.toLocaleString('en-IN', { style: 'currency', currency: 'INR' }).replace('₹', '')}
                            </p>
                        </div>
                    </div>
                </div>

                <InventoryForm
                    date={selectedDate}
                    isAggregated={true}
                    onTotalCalculated={setTotals}
                />
            </div>
        </div>
    );
};

export default AggregatedInventory;
