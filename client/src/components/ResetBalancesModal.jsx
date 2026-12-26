import { useState, useEffect } from 'react';
import api from '../api/axios';

const PAGE_SIZE = 100;
const ALL = 'all';

/** Super admin: permanently clear the ledger of one customer or of everyone. Requires typing RESET. */
const ResetBalancesModal = ({ onClose, onDone, onError }) => {
    const [customers, setCustomers] = useState(null); // every customer, inactive ones included
    const [target, setTarget] = useState('');
    const [typed, setTyped] = useState('');
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        const load = async () => {
            try {
                const rows = [];
                let totalPages = 1;
                for (let page = 1; page <= totalPages; page += 1) {
                    const res = await api.get('/api/customers', { params: { include_inactive: true, limit: PAGE_SIZE, page } });
                    rows.push(...res.data.customers);
                    totalPages = res.data.pagination?.totalPages ?? 1;
                }
                setCustomers(rows);
            } catch (err) {
                onError(err.response?.data?.message || 'Failed to load customers. Please try again.');
            }
        };
        load();
        // eslint-disable-next-line react-hooks/exhaustive-deps -- load once when the dialog opens
    }, []);

    const submit = async (e) => {
        e.preventDefault();
        setSaving(true);
        try {
            const scope = target === ALL ? { all: true } : { customer_id: Number(target) };
            const res = await api.post('/api/customers/reset', { ...scope, confirm: typed });
            onDone(res.data);
        } catch (err) {
            onError(err.response?.data?.message || 'Operation failed. Please try again.');
            setSaving(false);
        }
    };

    return (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4">
            <form onSubmit={submit} role="dialog" aria-label="Reset credit balances" className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6 space-y-4">
                <h3 className="text-lg font-bold text-gray-900">Reset credit balances</h3>
                <p className="text-sm text-red-600">This permanently deletes every credit and payment entry and sets the balance to zero. It cannot be undone.</p>
                <label className="block text-sm font-medium text-gray-700">
                    Customer
                    <select value={target} onChange={(e) => setTarget(e.target.value)} disabled={!customers}
                        className="mt-1 block w-full border border-gray-300 rounded-lg p-2">
                        <option value="">{customers ? 'Choose a customer…' : 'Loading…'}</option>
                        <option value={ALL}>All customers</option>
                        {(customers || []).map((c) => (
                            <option key={c.id} value={c.id}>{c.name}{c.is_active ? '' : ' (deleted)'}</option>
                        ))}
                    </select>
                </label>
                <label className="block text-sm font-medium text-gray-700">
                    Type RESET to confirm
                    <input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off"
                        className="mt-1 block w-full border border-gray-300 rounded-lg p-2" />
                </label>
                <div className="flex justify-end gap-3">
                    <button type="button" onClick={onClose} className="px-4 py-2 text-sm font-medium text-gray-700 border border-gray-300 rounded-lg hover:bg-gray-50">Cancel</button>
                    <button type="submit" disabled={!target || typed !== 'RESET' || saving}
                        className="px-4 py-2 text-sm font-medium text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed">
                        Delete entries
                    </button>
                </div>
            </form>
        </div>
    );
};

export default ResetBalancesModal;
