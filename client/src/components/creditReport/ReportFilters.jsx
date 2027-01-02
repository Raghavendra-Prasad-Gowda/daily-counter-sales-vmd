import { User } from 'lucide-react';
import DateRangePicker from '../DateRangePicker';

/** The date range, and for an admin whose entries to show. */
const ReportFilters = ({ fromDate, toDate, today, onRange, salesperson, range, people, createdBy, onPerson }) => (
    <div className="bg-slate-50/80 rounded-xl shadow-sm border border-slate-200 p-4 md:p-6 space-y-4">
        <DateRangePicker fromDate={fromDate} toDate={toDate} maxDate={today} onChange={onRange} />
        {!salesperson && (
        <div className="flex flex-wrap items-center gap-2">
            <User className="w-4 h-4 text-gray-400" />
            <label htmlFor="credit-report-person" className="text-sm font-medium text-gray-600">Added by:</label>
            <select id="credit-report-person" value={createdBy} onChange={(e) => onPerson(e.target.value)}
                className="bg-white px-3 py-2 md:py-3 rounded-lg border border-gray-200 shadow-sm min-h-[44px] text-gray-700 font-medium">
                <option value="">Everyone</option>
                {people.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
        </div>
        )}
        {salesperson && (
            <p className="text-sm text-gray-600">
                {range}
                {' · '}<span className="font-semibold text-blue-800">Your entries</span>
            </p>
        )}
    </div>
);

export default ReportFilters;
