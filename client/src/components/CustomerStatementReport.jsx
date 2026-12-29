import { useState, useEffect, useCallback, useRef } from 'react';
import { AlertCircle, Printer, User } from 'lucide-react';
import api from '../api/axios';
import Notification from './Notification';
import DateRangePicker from './DateRangePicker';
import InlineLoader from './InlineLoader';
import { formatRupees } from '../utils/constants';
import { formatBalance } from '../utils/balance';
import { fetchAllPages } from '../utils/fetchAllPages';
import { getIndiaDate, formatShortDate } from '../utils/dateUtils';

const LIST_FETCH_SIZE = 100; // the server's largest page; the whole customer list is read in pages of this size
const TYPE_LABELS = { OPENING: 'Opening balance', CREDIT_GIVEN: 'Credit given', PAYMENT: 'Payment received', REVERSAL: 'Reversal' };
// Print classes keep all columns inside a portrait page (iPad prints portrait whatever @page asks for).
const CELL = 'px-2 md:px-3 text-sm align-top print:px-1.5 print:text-[11px] print:leading-tight';
const MONEY = `${CELL} py-2 print:py-1 text-right whitespace-nowrap tabular-nums`;
const TH = 'px-2 md:px-3 py-2 text-xs font-semibold text-gray-600 uppercase tracking-wide align-bottom print:px-1.5 print:py-1 print:text-[10px]';

const Figure = ({ label, value, strong = false }) => (
    <div className={`px-3 py-3 print:px-2 print:py-1.5 ${strong ? 'bg-gray-100' : 'bg-white'}`}>
        <p className="text-xs uppercase tracking-wide text-gray-500 print:text-[9px]">{label}</p>
        <p className={`mt-1 text-lg md:text-xl tabular-nums text-gray-900 print:text-sm print:mt-0 ${strong ? 'font-bold' : 'font-semibold'}`}>{value}</p>
    </div>
);

/** The lines under one entry's Particulars: what was done (when it needs saying), each product, then the note. */
const particulars = (e) => {
    const products = e.products || [];
    // The money columns already say credit or received, so a line naming the type is needed only when it says more.
    const heading = e.type === 'CREDIT_GIVEN' && (products.length > 0 || e.note)
        ? ''
        : [TYPE_LABELS[e.type] || e.type, e.payment_mode].filter(Boolean).join(' · ');
    return [
        ...(heading ? [{ key: 'type', text: heading, tone: 'font-medium' }] : []),
        ...products.map((p) => ({ key: `p${p.id}`, text: p.name, quantity: p.quantity != null ? `${p.quantity}${p.unit ? ` ${p.unit}` : ''}` : '' })),
        ...(e.note ? [{ key: 'note', text: e.note, tone: 'text-gray-500 italic whitespace-pre-wrap' }] : []),
    ];
};

/** One entry is its own row group, so its lines stay together and its date and amounts appear once. */
const EntryRows = ({ entry }) => {
    const received = entry.signed_amount < 0;
    const lines = particulars(entry);
    return (
        <tbody className="border-t border-gray-200 print:break-inside-avoid">
            {lines.map((line, i) => {
                // The entry's own padding goes above its first line and below its last; lines sit close together.
                const pad = `${i === 0 ? 'pt-2 print:pt-1' : ''} ${i === lines.length - 1 ? 'pb-2 print:pb-1' : ''}`;
                return (
                    <tr key={line.key}>
                        {i === 0 && <td rowSpan={lines.length} className={`${CELL} py-2 print:py-1 whitespace-nowrap`}>{formatShortDate(entry.entry_date)}</td>}
                        <td className={`${CELL} ${pad} break-words ${line.tone || ''}`}>{line.text}</td>
                        <td className={`${CELL} ${pad} text-right whitespace-nowrap tabular-nums text-gray-700`}>{line.quantity}</td>
                        {i === 0 && (
                            <>
                                <td rowSpan={lines.length} className={MONEY}>{received ? '' : formatRupees(entry.amount)}</td>
                                <td rowSpan={lines.length} className={`${MONEY} text-green-700`}>{received ? formatRupees(entry.amount) : ''}</td>
                                <td rowSpan={lines.length} className={`${MONEY} font-semibold`}>{formatBalance(entry.running_balance)}</td>
                            </>
                        )}
                    </tr>
                );
            })}
        </tbody>
    );
};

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
        <div className="space-y-5 print:space-y-3">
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
                    <div className="flex justify-end no-print">
                        <button type="button" onClick={() => window.print()}
                            className="inline-flex items-center gap-2 px-4 py-2 min-h-[44px] bg-slate-700 text-white rounded-lg hover:bg-slate-800">
                            <Printer className="w-4 h-4" /> Print
                        </button>
                    </div>

                    <article className="bg-white rounded-xl shadow-sm border border-gray-200 p-3 md:p-6 space-y-4 print:border-0 print:shadow-none print:p-0 print:space-y-3">
                        <header className="flex flex-wrap items-end justify-between gap-3 border-b-2 border-gray-800 pb-3 print:pb-2">
                            <div>
                                <p className="text-sm font-bold uppercase tracking-widest text-gray-500">Vikas Milk Dairy</p>
                                <h3 className="text-xl font-extrabold text-gray-900 print:text-lg">Statement — {data.customer.name}</h3>
                                {data.customer.mobile && <p className="text-sm text-gray-600 print:text-xs">{data.customer.mobile}</p>}
                            </div>
                            <p className="text-sm text-gray-600 print:text-xs"><span className="text-gray-500">Period:</span> <span className="font-semibold">{period}</span></p>
                        </header>

                        <div className="grid grid-cols-2 lg:grid-cols-4 print:grid-cols-4 gap-px bg-gray-300 border border-gray-300">
                            <Figure label="Opening balance" value={formatBalance(data.opening_balance)} />
                            <Figure label="Credit given" value={formatRupees(totals.credit_given)} />
                            <Figure label="Received" value={formatRupees(totals.received)} />
                            <Figure label="Closing balance" value={formatBalance(data.closing_balance)} strong />
                        </div>

                        <div className="overflow-x-auto print:overflow-visible">
                            <table className="w-full border-collapse text-gray-900">
                                <thead className="bg-gray-100 border-y border-gray-400">
                                    <tr>
                                        <th className={`${TH} text-left`}>Date</th>
                                        <th className={`${TH} text-left w-full`}>Particulars</th>
                                        <th className={`${TH} text-right`}>Qty</th>
                                        <th className={`${TH} text-right`}>Credit given</th>
                                        <th className={`${TH} text-right`}>Received</th>
                                        <th className={`${TH} text-right`}>Balance</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    <tr>
                                        <td className={`${CELL} py-2 print:py-1 whitespace-nowrap`}>{formatShortDate(fromDate)}</td>
                                        <td colSpan={4} className={`${CELL} py-2 print:py-1 font-semibold`}>Balance brought forward</td>
                                        <td className={`${MONEY} font-semibold`}>{formatBalance(data.opening_balance)}</td>
                                    </tr>
                                    {entries.length === 0 && (
                                        <tr>
                                            <td colSpan={6} className="px-4 py-8 text-center text-gray-500 border-t border-gray-200">
                                                <AlertCircle className="inline w-4 h-4 mr-1 -mt-0.5" aria-hidden="true" />No entries in this period.
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                                {entries.map((e) => <EntryRows key={e.id} entry={e} />)}
                                <tbody className="border-y-2 border-gray-800 bg-gray-100 font-bold print:break-inside-avoid">
                                    <tr>
                                        <td className={`${CELL} py-2 print:py-1 whitespace-nowrap`}>{formatShortDate(toDate)}</td>
                                        <td colSpan={2} className={`${CELL} py-2 print:py-1`}>Closing balance</td>
                                        <td className={MONEY}>{formatRupees(totals.credit_given)}</td>
                                        <td className={MONEY}>{formatRupees(totals.received)}</td>
                                        <td className={MONEY}>{formatBalance(data.closing_balance)}</td>
                                    </tr>
                                </tbody>
                            </table>
                        </div>
                    </article>
                </>
            )}
        </div>
    );
};

export default CustomerStatementReport;
