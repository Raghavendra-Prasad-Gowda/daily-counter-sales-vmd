import { useState } from 'react';
import InventoryForm from '../components/InventoryForm';
import { Calendar } from 'lucide-react';

const AggregatedInventory = () => {
    const [selectedDate, setSelectedDate] = useState(new Date().toISOString().split('T')[0]);

    return (
        <div className="space-y-6">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div>
                    <h2 className="text-2xl font-bold text-gray-900">Aggregated Inventory</h2>
                    <p className="text-gray-500">View combined stock entries from all users for {new Date(selectedDate).toLocaleDateString()}</p>
                </div>

                <div className="flex items-center space-x-2 bg-white p-2 rounded-lg border border-gray-200 shadow-sm">
                    <Calendar className="w-5 h-5 text-gray-500" />
                    <input
                        type="date"
                        value={selectedDate}
                        onChange={(e) => setSelectedDate(e.target.value)}
                        className="outline-none text-gray-700 font-medium"
                    />
                </div>
            </div>

            <InventoryForm date={selectedDate} isAggregated={true} />
        </div>
    );
};

export default AggregatedInventory;
