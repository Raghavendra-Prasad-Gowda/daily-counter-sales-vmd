import { Calendar } from 'lucide-react';

/** From / To date inputs; keeps the range valid (from <= to). Shared by the Reports tabs. */
const DateRangePicker = ({ fromDate, toDate, maxDate, onChange }) => (
    <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-gray-400" />
            <span className="text-sm font-medium text-gray-600">From:</span>
            <div className="flex items-center bg-white px-3 py-2 md:py-3 rounded-lg border border-gray-200 shadow-sm min-h-[44px]">
                <input
                    type="date" aria-label="From date" value={fromDate} max={maxDate}
                    onChange={e => {
                        const val = e.target.value;
                        if (!val) return;
                        onChange(val, val > toDate ? val : toDate);
                    }}
                    className="outline-none text-gray-700 font-medium touch-manipulation"
                />
            </div>
        </div>
        <div className="flex items-center gap-2">
            <span className="text-sm font-medium text-gray-600">To:</span>
            <div className="flex items-center bg-white px-3 py-2 md:py-3 rounded-lg border border-gray-200 shadow-sm min-h-[44px]">
                <input
                    type="date" aria-label="To date" value={toDate} min={fromDate} max={maxDate}
                    onChange={e => {
                        const val = e.target.value;
                        if (!val) return;
                        onChange(val < fromDate ? val : fromDate, val);
                    }}
                    className="outline-none text-gray-700 font-medium touch-manipulation"
                />
            </div>
        </div>
    </div>
);

export default DateRangePicker;
