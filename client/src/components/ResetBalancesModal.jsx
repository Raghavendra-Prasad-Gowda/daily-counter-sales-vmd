import { useState, useEffect } from 'react';
import { Loader2 } from 'lucide-react';
import api from '../api/axios';
import { fetchAllPages } from '../utils/fetchAllPages';

const PAGE_SIZE = 100;
const ALL = 'all';

/** Super admin: permanently clear the ledger of one customer or of everyone. Requires typing RESET. */
const ResetBalancesModal = ({ onClose, onDone }) => {
    const [customers, setCustomers] = useState(null); // active customers; "All customers" also covers deleted ones
    const [target, setTarget] = useState('');
    const [typed, setTyped] = useState('');
    const [saving, setSaving] = useState(false);
    const [saveError, setSaveError] = useState('');

    const [progress, setProgress] = useState(null); // { page, totalPages } while a long list loads
    const [loadError, setLoadError] = useState('');
    const [attempt, setAttempt] = useState(0); // bumped by "Try again"

    useEffect(() => {
        let stale = false;
        const load = async () => {
            try {
                const { rows } = await fetchAllPages(async (page) => {
                    const res = await api.get('/api/customers', { params: { include_inactive: false, limit: PAGE_SIZE, page } });
                    if (!stale) setProgress({ page, totalPages: res.data.pagination?.totalPages ?? 1 });
                    return res;
                }, (data) => data.customers);
                if (!stale) setCustomers(rows);
            } catch (err) {
                // Shown inside the dialog: the page's error popup would sit behind it.
                if (!stale) setLoadError(err.response?.data?.message || 'Failed to load customers.');
            }
        };
        load();
        return () => { stale = true; };
    }, [attempt]);

    const retry = () => { setLoadError(''); setProgress(null); setAttempt((n) => n + 1); };

    const submit = async (e) => {
        e.preventDefault();
        setSaving(true);
        setSaveError('');
        try {
            const scope = target === ALL ? { all: true } : { customer_id: Number(target) };
            const res = await api.post('/api/customers/reset', { ...scope, confirm: typed });
            onDone(res.data);
        } catch (err) {
            setSaveError(err.response?.data?.message || 'Operation failed. Please try again.');
            setSaving(false);
        }
    };

    return (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4">
            <form onSubmit={submit} role="dialog" aria-label="Reset credit balances" className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6 space-y-4">
                <h3 className="text-lg font-bold text-gray-900">Reset credit balances</h3>
                <p className="text-sm text-red-600">This permanently deletes every credit and payment entry and sets the balance to zero. It cannot be undone.</p>
                {/* The list is only drawn once loaded: iOS Safari can keep showing a select's first label after it changes. */}
                <label className="block text-sm font-medium text-gray-700">
                    Customer
                    <select key={customers ? 'ready' : 'waiting'} value={target} onChange={(e) => setTarget(e.target.value)}
                        className="mt-1 block w-full border border-gray-300 rounded-lg p-2">
                        <option value="">Choose a customer…</option>
                        <option value={ALL}>All customers</option>
                        {(customers || []).map((c) => (
                            <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                    </select>
                </label>
                {!customers && !loadError && (
                    <p role="status" className="text-sm text-gray-500">
                        Loading customer names{progress && progress.totalPages > 1 ? ` (${progress.page} of ${progress.totalPages})` : ''}… “All customers” can be chosen now.
                    </p>
                )}
                {loadError && (
                    <p role="alert" className="text-sm text-red-700">
                        {loadError} <button type="button" onClick={retry} className="font-semibold underline">Try again</button>
                    </p>
                )}
                <label className="block text-sm font-medium text-gray-700">
                    Type RESET to confirm
                    <input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoCapitalize="characters"
                        className="mt-1 block w-full border border-gray-300 rounded-lg p-2" />
                </label>
                {saveError && <p role="alert" className="text-sm text-red-700">{saveError}</p>}
                {saving && <p role="status" className="text-sm text-gray-600">Deleting entries… this can take a while. Please keep this page open.</p>}
                <div className="flex justify-end gap-3">
                    <button type="button" onClick={onClose} disabled={saving} className="disabled:opacity-50 px-4 py-2 text-sm font-medium text-gray-700 border border-gray-300 rounded-lg hover:bg-gray-50">Cancel</button>
                    <button type="submit" disabled={!target || typed !== 'RESET' || saving}
                        className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed">
                        {saving && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                        {saving ? 'Deleting…' : 'Delete entries'}
                    </button>
                </div>
            </form>
        </div>
    );
};

export default ResetBalancesModal;
