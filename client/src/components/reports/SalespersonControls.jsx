import { User } from 'lucide-react';
import DateRangePicker from '../DateRangePicker';
import { PrintButton } from './ReportStates';

const SalespersonControls = ({ fromDate, toDate, maxDate, onRange, users, selectedUserId, onUser, selectedUser, dateLabel }) => (
    <div className="bg-slate-50/80 backdrop-blur-sm rounded-xl shadow-sm border border-slate-200 p-5">
        <div className="flex flex-col md:flex-row md:items-center gap-4 flex-wrap">
            <DateRangePicker
                fromDate={fromDate} toDate={toDate} maxDate={maxDate}
                onChange={onRange}
            />
            <div className="flex items-center gap-3">
                <User className="w-4 h-4 text-gray-400" />
                <span className="text-sm font-medium text-gray-600">Salesperson:</span>
                <div className="flex items-center bg-white px-3 py-2 md:py-3 rounded-lg border border-gray-200 shadow-sm min-h-[44px]">
                    <select
                        aria-label="Salesperson"
                        value={selectedUserId}
                        onChange={e => onUser(e.target.value)}
                        className="outline-none text-gray-700 font-medium pr-2 bg-transparent touch-manipulation"
                    >
                        {users.map(u => (
                            <option key={u.id} value={u.id}>{u.username}</option>
                        ))}
                    </select>
                </div>
            </div>
            {selectedUser && (
                <div className="flex items-center gap-2 px-4 py-2 bg-blue-50/80 rounded-full border border-blue-100 min-h-[44px]">
                    <span className="text-sm font-medium text-blue-600">{selectedUser.username} •</span>
                    <span className="text-sm font-bold text-blue-800">{dateLabel}</span>
                </div>
            )}
            <PrintButton />
        </div>
    </div>
);

export default SalespersonControls;
