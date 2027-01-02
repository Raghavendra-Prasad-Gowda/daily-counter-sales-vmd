import { Search, ChevronsLeft, ChevronsRight } from 'lucide-react';
import InlineLoader from '../InlineLoader';
import { balanceTextClass, balanceAvatarClass, formatBalance } from '../../utils/balance';

/** The salesperson's searchable customer list, which can be shrunk to a thin rail. */
const SalesCustomerList = ({ customers, loading, search, onSearch, selectedId, onSelect, collapsed, onCollapse }) => (
<aside aria-label="Customers" className={`${collapsed ? 'w-12 sm:w-14' : 'w-[44%] sm:w-72 xl:w-96'} shrink-0 lg:sticky lg:top-4`}>
    {collapsed && (
        <button type="button" onClick={() => onCollapse(false)} title="Expand customer list" aria-label="Expand customer list"
            className="flex w-12 sm:w-14 min-h-[12rem] py-4 flex-col items-center justify-center gap-3 bg-slate-700 rounded-xl shadow-sm text-white hover:bg-slate-800">
            <ChevronsRight className="w-6 h-6" /><span className="text-[11px] font-semibold tracking-wide [writing-mode:vertical-rl]">Customers</span>
        </button>
    )}
    <div className={`${collapsed ? 'hidden' : 'flex'} bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden flex-col`}>
        <div className="p-2 sm:p-3 border-b border-gray-200">
            <div className="flex items-center gap-1 sm:gap-2">
                <div className="relative flex-1 min-w-0">
                    <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                        <Search className="h-5 w-5 text-gray-400" aria-hidden="true" />
                    </div>
                    <input
                        type="search" value={search} onChange={e => onSearch(e.target.value)}
                        placeholder="Search customer by name" aria-label="Search customers"
                        className="block w-full pl-9 sm:pl-10 pr-2 sm:pr-3 py-2 text-sm sm:text-base border border-gray-300 rounded-lg focus:ring-blue-500 focus:border-blue-500"
                    />
                </div>
                <button type="button" onClick={() => onCollapse(true)} title="Collapse customer list" aria-label="Collapse customer list"
                    className="shrink-0 inline-flex items-center gap-1 px-2.5 py-2 rounded-lg bg-slate-700 text-white shadow-sm hover:bg-slate-800 disabled:opacity-50">
                    <ChevronsLeft className="w-5 h-5" /><span className="text-sm font-semibold">Hide</span>
                </button>
            </div>
        </div>
        <ul className="divide-y divide-gray-100 overflow-y-auto overscroll-contain min-h-[18rem] max-h-[70vh]" aria-label="Customer list">
            {loading && <li><InlineLoader message="Loading customers…" /></li>}
            {!loading && customers.length === 0 && (
                <li className="px-6 py-8 text-center text-gray-500">{search.trim() ? 'No customers match your search' : 'No customers yet'}</li>
            )}
            {customers.map(c => {
                const isOpen = selectedId === c.id;
                return (
                    <li key={c.id}>
                        <button type="button" onClick={() => onSelect(c)} aria-current={isOpen ? 'true' : undefined}
                            className={`w-full flex flex-col items-start sm:flex-row sm:items-center gap-1 sm:gap-3 px-2 sm:px-4 py-2 sm:py-3 text-left border-l-4 ${isOpen ? 'bg-blue-50 border-blue-600' : 'border-transparent hover:bg-gray-50'}`}>
                            <span aria-hidden="true" className={`shrink-0 w-9 h-9 rounded-full hidden sm:flex items-center justify-center text-xs font-bold ${balanceAvatarClass(c.balance)}`}>
                                {c.name.trim().slice(0, 2).toUpperCase()}
                            </span>
                            <span className="min-w-0 w-full sm:w-auto sm:flex-1">
                                <span className="block font-semibold text-gray-900 truncate">{c.name}</span>
                                {c.mobile && <span className="block text-xs sm:text-sm text-gray-500 truncate">{c.mobile}</span>}
                            </span>
                            <span className={`shrink-0 text-sm font-bold sm:text-right ${balanceTextClass(c.balance)}`}>{formatBalance(c.balance)}</span>
                        </button>
                    </li>
                );
            })}
        </ul>
    </div>
</aside>
);

export default SalesCustomerList;
