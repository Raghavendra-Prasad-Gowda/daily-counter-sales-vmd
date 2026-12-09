import { useState, useEffect, useCallback, useRef } from 'react';
import { AlertCircle, Printer, User } from 'lucide-react';
import api from '../api/axios';
import Notification from './Notification';
import DateRangePicker from './DateRangePicker';
import InlineLoader from './InlineLoader';
import { formatRupees } from '../utils/constants';
import { balanceTextClass, formatBalance } from '../utils/balance';
import { fetchAllPages } from '../utils/fetchAllPages';
import { getIndiaDate, formatShortDate } from '../utils/dateUtils';

const LIST_FETCH_SIZE = 100; // the server's largest page; the whole customer list is read in pages of this size
const TH = 'px-3 md:px-4 py-3 text-xs font-bold text-blue-800 uppercase tracking-wide';
const TYPE_LABELS = { OPENING: 'Opening balance', CREDIT_GIVEN: 'Credit given', PAYMENT: 'Payment received', REVERSAL: 'Reversal' };

const Card = ({ label, value, tone = 'text-gray-900' }) => (
    <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-4 md:p-5">
        <p className="text-sm font-medium text-gray-500">{label}</p>
        <p className={`text-2xl md:text-3xl font-extrabold mt-1 ${tone}`}>{value}</p>
    </div>
);

/**
 * Customer statement (admin): pick one customer and a date range to get their ledger as a statement —
 * balance brought forward, every entry in the range with the running balance, and the closing balance.
 * Printable. Data: GET /api/customers/:id/statement.
 */
const CustomerStatementReport = () => {
    const today = getIndiaDate();
    const [fromDate, setFromDate] = useState(today);
    const [toDate, setToDate] = useState(today);
    const [customers, setCustomers] = useState([]);
    const [customerId, setCustomerId] = useState('');
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(false);
    const [notification, setNotification] = useState(null);

    const latest = useRef(0); // only the newest request may update the screen

    useEffect(() => {
        let stale = false;
        fetchAllPages(
            (page) => api.get('/api/customers', { params: { include_inactive: true, limit: LIST_FETCH_SIZE, page } }),
            (d) => d.customers
        )
            .then(({ rows }) => { if (!stale) setCustomers([...rows].sort((a, b) => a.name.localeCompare(b.name))); })
            .catch((err) => { if (!stale) setNotification({ type: 'error', message: err.response?.data?.message || 'Failed to load customers. Please try again.' }); });
        return () => { stale = true; };
    }, []);

    const fetchStatement = useCallback(async () => {
        if (!customerId) { setData(null); return; }
        const mine = ++latest.current;
        setLoading(true);
        try {
            const res = await api.get(`/api/customers/${customerId}/statement`, { params: { from: fromDate, to: toDate } });
            if (mine === latest.current) setData(res.data);
        } catch (err) {
            if (mine !== latest.current) return;
            setData(null);
            setNotification({ type: 'error', message: err.response?.data?.message || 'Failed to load the statement. Please try again.' });
        } finally {
            if (mine === latest.current) setLoading(false);
        }
    }, [customerId, fromDate, toDate]);

    useEffect(() => { fetchStatement(); }, [fetchStatement]);

    const changeRange = (from, to) => { setFromDate(from); setToDate(to); };

    const entries = data?.entries || [];
    const totals = data?.totals || { credit_given: 0, received: 0, entries: 0 };
    const period = fromDate === toDate ? formatShortDate(fromDate) : `${formatShortDate(fromDate)} — ${formatShortDate(toDate)}`;

    return (
        <div className="space-y-5">
            {notification && (
                <Notification type={notification.type} message={notification.message} onClose={() => setNotification(null)} />
            )}

            <div className="no-print bg-slate-50/80 rounded-xl shadow-sm border border-slate-200 p-4 md:p-6 space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                    <User className="w-4 h-4 text-gray-400" />
                    <label htmlFor="statement-customer" className="text-sm font-medium text-gray-600">Customer:</label>
                    <select id="statement-customer" value={customerId} onChange={(e) => setCustomerId(e.target.value)}
                        className="bg-white px-3 py-2 md:py-3 rounded-lg border border-gray-200 shadow-sm min-h-[44px] text-gray-700 font-medium">
                        <option value="">Select a customer…</option>
                        {customers.map((c) => <option key={c.id} value={c.id}>{c.name}{c.is_active === false ? ' (deleted)' : ''}</option>)}
                    </select>
                </div>
                <DateRangePicker fromDate={fromDate} toDate={toDate} maxDate={today} onChange={changeRange} />
            </div>

            {!customerId && (
                <div className="flex flex-col items-center justify-center py-16 text-gray-400 bg-white rounded-2xl border border-gray-200 shadow-md">
                    <User className="w-10 h-10 mb-2" />
                    <p className="text-lg font-medium">Select a customer to see their statement.</p>
                </div>
            )}

            {customerId && loading && (
                <div className="bg-white rounded-2xl border border-gray-200 shadow-md">
                    <InlineLoader message="Loading statement…" className="py-16" />
                </div>
            )}

            {customerId && !loading && data !== null && (
                <>
                    <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                            <h3 className="text-xl font-extrabold text-gray-900">Statement — {data.customer.name}</h3>
                            <p className="text-sm text-gray-600">{data.customer.mobile ? `${data.customer.mobile} · ` : ''}{period}</p>
                        </div>
                        <button type="button" onClick={() => window.print()}
                            className="no-print inline-flex items-center gap-2 px-4 py-2 min-h-[44px] bg-slate-700 text-white rounded-lg hover:bg-slate-800">
                            <Printer className="w-4 h-4" /> Print
                        </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                        <Card label="Opening balance" value={formatBalance(data.opening_balance)} tone={balanceTextClass(data.opening_balance)} />
                        <Card label="Credit given" value={formatRupees(totals.credit_given)} tone="text-red-600" />
                        <Card label="Received" value={formatRupees(totals.received)} tone="text-green-600" />
                        <Card label="Closing balance" value={formatBalance(data.closing_balance)} tone={balanceTextClass(data.closing_balance)} />
                    </div>

                    <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-x-auto">
                        <table className="min-w-full divide-y divide-gray-200">
                            <thead className="bg-blue-50 border-b border-blue-100">
                                <tr>
                                    <th className={`${TH} text-left`}>Date</th>
                                    <th className={`${TH} text-left`}>Type</th>
                                    <th className={`${TH} text-left`}>Details</th>
                                    <th className={`${TH} text-right`}>Credit given</th>
                                    <th className={`${TH} text-right`}>Received</th>
                                    <th className={`${TH} text-right`}>Balance</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-gray-200">
                                <tr className="bg-gray-50">
                                    <td className="px-3 md:px-4 py-3 text-sm whitespace-nowrap">{formatShortDate(fromDate)}</td>
                                    <td colSpan={4} className="px-3 md:px-4 py-3 text-sm font-semibold text-gray-700">Balance brought forward</td>
                                    <td className={`px-3 md:px-4 py-3 text-sm text-right font-semibold whitespace-nowrap ${balanceTextClass(data.opening_balance)}`}>{formatBalance(data.opening_balance)}</td>
                                </tr>
                                {entries.length === 0 && (
                                    <tr>
                                        <td colSpan={6} className="px-4 py-8 text-center text-gray-500">
                                            <AlertCircle className="inline w-4 h-4 mr-1 -mt-0.5" aria-hidden="true" />No entries in this period.
                                        </td>
                                    </tr>
                                )}
                                {entries.map((e) => {
                                    const received = e.signed_amount < 0;
                                    const details = [
                                        e.payment_mode,
                                        ...(e.products || []).map((p) => `${p.name}${p.quantity != null ? ` × ${p.quantity}${p.unit ? ` ${p.unit}` : ''}` : ''}`),
                                        e.note,
                                    ].filter(Boolean).join(' · ');
                                    return (
                                        <tr key={e.id}>
                                            <td className="px-3 md:px-4 py-3 text-sm whitespace-nowrap">{formatShortDate(e.entry_date)}</td>
                                            <td className="px-3 md:px-4 py-3 text-sm whitespace-nowrap">{TYPE_LABELS[e.type] || e.type}</td>
                                            <td className="px-3 md:px-4 py-3 text-sm whitespace-pre-wrap break-words max-w-xs">{details || '—'}</td>
                                            <td className="px-3 md:px-4 py-3 text-sm text-right whitespace-nowrap text-red-600 font-semibold">{received ? '' : formatRupees(e.amount)}</td>
                                            <td className="px-3 md:px-4 py-3 text-sm text-right whitespace-nowrap text-green-600 font-semibold">{received ? formatRupees(e.amount) : ''}</td>
                                            <td className={`px-3 md:px-4 py-3 text-sm text-right whitespace-nowrap font-semibold ${balanceTextClass(e.running_balance)}`}>{formatBalance(e.running_balance)}</td>
                                        </tr>
                                    );
                                })}
                                <tr className="bg-gray-50">
                                    <td className="px-3 md:px-4 py-3 text-sm whitespace-nowrap">{formatShortDate(toDate)}</td>
                                    <td colSpan={2} className="px-3 md:px-4 py-3 text-sm font-semibold text-gray-700">Closing balance</td>
                                    <td className="px-3 md:px-4 py-3 text-sm text-right font-semibold whitespace-nowrap text-red-600">{formatRupees(totals.credit_given)}</td>
                                    <td className="px-3 md:px-4 py-3 text-sm text-right font-semibold whitespace-nowrap text-green-600">{formatRupees(totals.received)}</td>
                                    <td className={`px-3 md:px-4 py-3 text-sm text-right font-bold whitespace-nowrap ${balanceTextClass(data.closing_balance)}`}>{formatBalance(data.closing_balance)}</td>
                                </tr>
                            </tbody>
                        </table>
                    </div>
                </>
            )}
        </div>
    );
};

export default CustomerStatementReport;
