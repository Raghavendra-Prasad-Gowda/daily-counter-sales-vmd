import { Search } from 'lucide-react';
import InlineLoader from '../InlineLoader';
import { balanceTextClass, formatBalance } from '../../utils/balance';

/** Type a name or mobile, tap a customer to add them. Nothing lists until something is typed. */
const CustomerSearch = ({ inputRef, query, onQuery, full, maxCustomers, loading, found, onAdd }) => {
    const term = query.trim();
    return (
        <>
        <div className="relative">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input type="text" ref={inputRef} value={query} disabled={full} aria-label="Search customer to add" placeholder="Search customer to add"
                onChange={e => onQuery(e.target.value)}
                className="w-full min-h-[48px] border-2 border-blue-600 rounded-lg pl-9 pr-3 text-base disabled:border-gray-300 disabled:bg-gray-100" />
        </div>
        {full && <p className="text-sm font-medium text-gray-600">{maxCustomers} customers is the most one save can hold.</p>}
        {term && !full && (
            <ul aria-label="Customers to add" className="bg-white border border-gray-300 rounded-lg shadow-lg max-h-72 overflow-y-auto divide-y divide-gray-100">
                {loading && <li><InlineLoader message="Loading customers…" className="py-6" /></li>}
                {!loading && found.length === 0 && <li className="p-3 text-sm text-gray-500">No more customers match.</li>}
                {found.map(c => (
                    <li key={c.id}>
                        <button type="button" onClick={() => onAdd(c)} className="w-full min-h-[52px] flex items-center justify-between gap-3 px-3 py-1 text-left hover:bg-blue-50">
                            <span className="min-w-0">
                                <span className="block font-semibold text-gray-900 truncate">{c.name}</span>
                                <span className={`block text-xs ${balanceTextClass(c.balance)}`}>{formatBalance(c.balance)}</span>
                            </span>
                            <span className="text-sm font-bold text-blue-700 whitespace-nowrap">+ Add</span>
                        </button>
                    </li>
                ))}
            </ul>
        )}
        </>
    );
};

export default CustomerSearch;
