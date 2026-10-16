import { useState } from 'react';
import { Filter, X } from 'lucide-react';
import { EMPTY_FILTERS, countActiveFilters } from '../utils/ledgerFilters';

const TYPE_OPTIONS = [
    { value: 'OPENING', label: 'Opening balance' },
    { value: 'CREDIT_GIVEN', label: 'Credit given' },
    { value: 'PAYMENT', label: 'Payment received' },
    { value: 'REVERSAL', label: 'Reversal' },
];

const FIELD = 'mt-1 block w-full border border-gray-300 rounded-md shadow-sm p-2 text-sm bg-white';
const LABEL = 'block text-xs font-semibold text-gray-600 uppercase tracking-wide';

/**
 * Collapsible filter bar for the ledger table — one control per filterable column
 * (Date, Type, Products, Note, Added By, Amount). Balance is a running total, so it has no filter.
 * `options` holds the people and products that actually appear in this ledger.
 */
const LedgerFilters = ({ filters, onChange, options, matching, total }) => {
    const [open, setOpen] = useState(false);
    const active = countActiveFilters(filters);
    const set = (key) => (e) => onChange({ ...filters, [key]: e.target.value });

    return (
        <div className="bg-white rounded-xl shadow-sm border border-gray-200">
            <div className="p-3 md:p-4 flex flex-wrap items-center justify-between gap-3">
                <button
                    type="button"
                    onClick={() => setOpen(o => !o)}
                    aria-expanded={open}
                    className="inline-flex items-center px-3 py-2 text-sm font-medium border border-gray-300 rounded-md text-gray-700 hover:bg-gray-50"
                >
                    <Filter className="w-4 h-4 mr-2" /> Filters
                    {active > 0 && (
                        <span className="ml-2 px-2 py-0.5 text-xs font-semibold rounded-full bg-blue-600 text-white" aria-label={`${active} active filters`}>{active}</span>
                    )}
                </button>
                {active > 0 && (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-gray-600">
                        <span>{matching} of {total} entries match</span>
                        <button type="button" onClick={() => onChange(EMPTY_FILTERS)} className="inline-flex items-center whitespace-nowrap text-blue-600 hover:text-blue-800">
                            <X className="w-4 h-4 mr-1" /> Clear filters
                        </button>
                    </div>
                )}
            </div>

            {open && (
                <div className="px-3 md:px-4 pb-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 border-t border-gray-100 pt-3">
                    <div>
                        <label htmlFor="lf-from" className={LABEL}>Date from</label>
                        <input id="lf-from" type="date" value={filters.from} max={filters.to || undefined} onChange={set('from')} className={FIELD} />
                    </div>
                    <div>
                        <label htmlFor="lf-to" className={LABEL}>Date to</label>
                        <input id="lf-to" type="date" value={filters.to} min={filters.from || undefined} onChange={set('to')} className={FIELD} />
                    </div>
                    <div>
                        <label htmlFor="lf-type" className={LABEL}>Type</label>
                        <select id="lf-type" value={filters.type} onChange={set('type')} className={FIELD}>
                            <option value="">All types</option>
                            {TYPE_OPTIONS.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                        </select>
                    </div>
                    <div>
                        <label htmlFor="lf-product" className={LABEL}>Product</label>
                        <select id="lf-product" value={filters.product_id} onChange={set('product_id')} className={FIELD}>
                            <option value="">All products</option>
                            {(options?.products || []).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
                        </select>
                    </div>
                    <div>
                        <label htmlFor="lf-user" className={LABEL}>Added by</label>
                        <select id="lf-user" value={filters.created_by} onChange={set('created_by')} className={FIELD}>
                            <option value="">Everyone</option>
                            {(options?.users || []).map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
                        </select>
                    </div>
                    <div>
                        <label htmlFor="lf-q" className={LABEL}>Note contains</label>
                        <input id="lf-q" type="text" maxLength={100} value={filters.q} onChange={set('q')} placeholder="Search notes" className={FIELD} />
                    </div>
                    <div>
                        <label htmlFor="lf-min" className={LABEL}>Min amount (₹)</label>
                        <input id="lf-min" type="number" min="0" step="0.01" value={filters.min_amount} onChange={set('min_amount')} className={FIELD} />
                    </div>
                    <div>
                        <label htmlFor="lf-max" className={LABEL}>Max amount (₹)</label>
                        <input id="lf-max" type="number" min="0" step="0.01" value={filters.max_amount} onChange={set('max_amount')} className={FIELD} />
                    </div>
                </div>
            )}
        </div>
    );
};

export default LedgerFilters;
