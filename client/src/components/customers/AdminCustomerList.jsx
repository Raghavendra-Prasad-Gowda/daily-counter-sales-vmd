import { Search, ChevronsLeft, ChevronsRight, GripVertical } from 'lucide-react';
import { DndContext, closestCenter, PointerSensor, KeyboardSensor, useSensor, useSensors } from '@dnd-kit/core';
import { SortableContext, verticalListSortingStrategy, sortableKeyboardCoordinates } from '@dnd-kit/sortable';
import InlineLoader from '../InlineLoader';
import SortableCustomerItem from './SortableCustomerItem';
import { formatRupees } from '../../utils/constants';
import { balanceTextClass, balanceAvatarClass, formatBalance } from '../../utils/balance';

const STATUS_FILTERS = [
    { value: '', label: 'All' },
    { value: 'pending', label: 'Pending' },
    { value: 'cleared', label: 'Cleared' },
    { value: 'advance', label: 'Advance' },
    { value: 'credit_today', label: "Today's Credit" },
    { value: 'recovery_today', label: "Today's Recovery" },
];

/** The admin's customer list: search, balance and activity filters, and the drag-to-reorder mode. */
const AdminCustomerList = ({ customers, loading, search, onSearch, status, onStatus, showInactive, onShowInactive, collapsed, onCollapse, reorder, selectedId, onSelect, pendingCount, advanceCount }) => {
    const reorderMode = reorder.active;
    const sensors = useSensors(
        useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
        useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
    );

    return (
        <aside
            aria-label="Customers"
            className={`${reorderMode ? 'w-full' : collapsed ? 'w-12 sm:w-14' : 'w-[44%] sm:w-72 xl:w-96'} shrink-0 lg:sticky lg:top-4`}
        >
            {collapsed && (
                <button
                    type="button"
                    onClick={() => onCollapse(false)}
                    title="Expand customer list"
                    aria-label="Expand customer list"
                    className="flex w-12 sm:w-14 min-h-[12rem] py-4 flex-col items-center justify-center gap-3 bg-slate-700 rounded-xl shadow-sm text-white hover:bg-slate-800"
                >
                    <ChevronsRight className="w-6 h-6" /><span className="text-[11px] font-semibold tracking-wide [writing-mode:vertical-rl]">Customers</span>
                </button>
            )}
            <div className={`${collapsed ? 'hidden' : 'flex'} bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden flex-col`}>
                <div className="p-2 sm:p-3 space-y-2 sm:space-y-3 border-b border-gray-200">
                    <div className="flex items-center gap-1 sm:gap-2">
                        <div className="relative flex-1 min-w-0">
                            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                                <Search className="h-5 w-5 text-gray-400" />
                            </div>
                            <input
                                type="text"
                                placeholder="Search by name or mobile..."
                                aria-label="Search customers"
                                value={search}
                                disabled={reorderMode}
                                onChange={(e) => onSearch(e.target.value)}
                                className="block w-full pl-9 sm:pl-10 pr-2 sm:pr-3 py-2 text-sm sm:text-base border border-gray-300 rounded-lg focus:ring-blue-500 focus:border-blue-500"
                            />
                        </div>
                        <button
                            type="button"
                            onClick={() => onCollapse(true)}
                            disabled={reorderMode}
                            title="Collapse customer list"
                            aria-label="Collapse customer list"
                            className="shrink-0 inline-flex items-center gap-1 px-2.5 py-2 rounded-lg bg-slate-700 text-white shadow-sm hover:bg-slate-800 disabled:opacity-50"
                        >
                            <ChevronsLeft className="w-5 h-5" /><span className="text-sm font-semibold">Hide</span>
                        </button>
                    </div>
                    <div className={`flex flex-wrap gap-1 sm:gap-2 ${reorderMode ? 'opacity-50' : ''}`} role="group" aria-label="Filter by balance" inert={reorderMode}>
                        {STATUS_FILTERS.map(f => (
                            <button
                                key={f.value}
                                type="button"
                                aria-pressed={status === f.value}
                                onClick={() => onStatus(f.value)}
                                className={`flex-1 px-2 sm:px-3 py-1.5 text-xs sm:text-sm font-semibold rounded-lg ${status === f.value ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}
                            >
                                {f.label}
                            </button>
                        ))}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className={`flex items-center text-xs sm:text-sm text-gray-700 select-none ${reorderMode ? 'opacity-50' : ''}`}>
                            <input
                                type="checkbox"
                                checked={showInactive}
                                disabled={reorderMode}
                                onChange={(e) => onShowInactive(e.target.checked)}
                                className="h-4 w-4 mr-2 text-blue-600 border-gray-300 rounded"
                            />
                            Show deleted customers
                        </label>
                        {!reorderMode && (
                            <button
                                type="button"
                                onClick={reorder.start}
                                disabled={loading || customers.length < 2}
                                className="w-full inline-flex items-center justify-center px-3 py-2 text-sm font-semibold rounded-lg bg-indigo-600 text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50"
                            >
                                <GripVertical className="w-4 h-4 mr-1" aria-hidden="true" /> Reorder customers
                            </button>
                        )}
                    </div>
                    {reorderMode && (
                        <div className="p-2 sm:p-3 rounded-lg border border-blue-200 bg-blue-50 space-y-2" role="status">
                            <p className="text-xs sm:text-sm font-medium text-blue-900">Reordering all {customers.length} customers — drag by the handle, or use the arrows to move one up, down or to the top. Nothing is saved yet.</p>
                            <div className="flex gap-2">
                                <button type="button" onClick={reorder.cancel}
                                    className="flex-1 px-3 py-1.5 text-xs sm:text-sm font-semibold rounded-lg border border-gray-300 bg-white text-gray-700 hover:bg-gray-50">
                                    Cancel
                                </button>
                                <button type="button" onClick={reorder.save}
                                    className="flex-1 px-3 py-1.5 text-xs sm:text-sm font-semibold rounded-lg bg-blue-600 text-white hover:bg-blue-700">
                                    Save order
                                </button>
                            </div>
                        </div>
                    )}
                </div>

                <ul className={reorderMode ? 'divide-y divide-gray-200 overflow-y-auto overscroll-contain min-h-[18rem] max-h-[80vh]' : 'divide-y divide-gray-100 overflow-y-auto overscroll-contain min-h-[18rem] max-h-[70vh]'} aria-label="Customer list">
                    {loading && (
                        <li className="col-span-full"><InlineLoader message="Loading customers…" /></li>
                    )}
                    {!loading && customers.length === 0 && (
                        <li className="col-span-full px-6 py-8 text-center text-gray-500">No customers found</li>
                    )}
                    {customers.length > 0 && (
                    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={reorder.dragEnd}>
                    <SortableContext items={customers.map(c => c.id)} strategy={verticalListSortingStrategy}>
                    {customers.map((c, index) => {
                        const isOpen = selectedId === c.id;
                        return (
                            <SortableCustomerItem key={c.id} customer={c} reorder={reorderMode} position={index + 1} total={customers.length} onMove={reorder.move}>
                                <button
                                    type="button"
                                    onClick={() => onSelect(c)}
                                    disabled={reorderMode}
                                    aria-current={isOpen ? 'true' : undefined}
                                    className={`w-full flex flex-col items-start ${reorderMode ? 'gap-0.5 px-2 py-2.5' : 'sm:flex-row sm:items-center gap-1 sm:gap-3 px-2 sm:px-4 py-2 sm:py-3'} text-left border-l-4 ${isOpen ? 'bg-blue-50 border-blue-600' : 'border-transparent hover:bg-gray-50'} ${c.is_active ? '' : 'text-gray-400'}`}
                                >
                                    <span aria-hidden="true" className={`shrink-0 w-9 h-9 rounded-full ${reorderMode ? 'hidden' : 'hidden sm:flex'} items-center justify-center text-xs font-bold ${balanceAvatarClass(c.balance)}`}>
                                        {c.name.trim().slice(0, 2).toUpperCase()}
                                    </span>
                                    <span className={`min-w-0 w-full ${reorderMode ? '' : 'sm:w-auto sm:flex-1'}`}>
                                        <span className="block font-semibold text-gray-900 truncate">
                                            {c.name}
                                            {!c.is_active && <span className="ml-2 px-2 text-xs font-semibold rounded-full bg-red-100 text-red-800">Deleted</span>}
                                        </span>
                                        <span className="block text-xs sm:text-sm text-gray-500 truncate">{c.mobile || '—'}</span>
                                    </span>
                                    <span className={`shrink-0 ${reorderMode ? '' : 'sm:text-right'}`}>
                                        <span className={`block text-sm font-bold ${balanceTextClass(c.balance)}`}>
                                            {formatBalance(c.balance)}
                                        </span>
                                        {c.today_amount !== undefined && (
                                            <span className={`block text-xs font-semibold ${status === 'credit_today' ? 'text-red-600' : 'text-green-600'}`}>
                                                {status === 'credit_today' ? 'Credit' : 'Paid'} today {formatRupees(c.today_amount)}
                                            </span>
                                        )}
                                    </span>
                                </button>
                            </SortableCustomerItem>
                        );
                    })}
                    </SortableContext>
                    </DndContext>
                    )}
                </ul>

                <div className="px-2 sm:px-4 py-2 text-xs text-gray-500 bg-gray-50 border-t border-gray-200">
                    {customers.length} customers · {pendingCount} pending · {advanceCount} advance
                </div>
            </div>
        </aside>
    );
};

export default AdminCustomerList;
