import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import api from '../api/axios';
import { useLatestRequest } from '../utils/useLatestRequest';
import { ArrowLeft, BookOpen } from 'lucide-react';
import Notification from '../components/Notification';
import InlineLoader from '../components/InlineLoader';
import Pagination from '../components/Pagination';
import { formatRupees } from '../utils/constants';
import { balanceTextClass, formatBalance } from '../utils/balance';
import { getIndiaDate, formatDateDisplay, formatShortDate } from '../utils/dateUtils';

const EMPTY_SUMMARY = {
    rows: [],
    totals: { credit_given: 0, recovered: 0, balance_owed: 0 },
    total_outstanding: 0,
    total_advance: 0,
    pagination: null,
};

const PAGE_SIZE = 25;

// '' = everything that happened that day; the other two list only that kind of entry, with extra detail.
const VIEWS = [
    { value: '', label: 'All activity' },
    { value: 'credit', label: 'Credit given' },
    { value: 'recovery', label: 'Recovered' },
];
const MODE_LABELS = { CASH: 'Cash', UPI: 'UPI', BANK: 'Bank' };
const formatProduct = (p) => `${p.name}${p.quantity == null ? '' : ` × ${p.quantity}${p.unit ? ` ${p.unit}` : ''}`}`;

const HEAD = 'px-3 md:px-6 py-3 text-[11px] sm:text-xs font-bold text-blue-800 uppercase tracking-wide align-bottom';
const CELL = 'px-3 md:px-6 py-3 sm:py-4 text-xs sm:text-sm text-right whitespace-nowrap';

/**
 * Admin-only daily view: for one day (today by default) how much credit was given to and recovered
 * from each customer who had activity, and what each of them owes as of the end of that day.
 */
const CustomerDailySummary = ({ endpoint = '/api/customers/daily-summary', backTo = '/customers', backLabel = 'Back to customers', salesperson = false }) => {
    const today = getIndiaDate();
    const [date, setDate] = useState(today);
    const [page, setPage] = useState(1);
    const [view, setView] = useState('');
    const [summary, setSummary] = useState(EMPTY_SUMMARY);
    const [loading, setLoading] = useState(true);
    const [notification, setNotification] = useState(null);

    const startRequest = useLatestRequest();

    const fetchSummary = useCallback(async () => {
        const isLatest = startRequest();
        setLoading(true);
        try {
            const params = { date, page, limit: PAGE_SIZE };
            if (view) params.view = view;
            const res = await api.get(endpoint, { params });
            if (!isLatest()) return;
            setSummary({ ...EMPTY_SUMMARY, ...res.data });
            // The server clamps a page past the end (e.g. after switching to a shorter day); follow it.
            if (res.data.pagination && res.data.pagination.page !== page) setPage(res.data.pagination.page);
        } catch (err) {
            if (!isLatest()) return;
            setSummary(EMPTY_SUMMARY);
            setNotification({ type: 'error', message: err.response?.data?.message || 'Failed to load the daily summary. Please try again.' });
        } finally {
            if (isLatest()) setLoading(false);
        }
    }, [endpoint, date, page, view, startRequest]);

    useEffect(() => {
        fetchSummary();
    }, [fetchSummary]);

    // Say which day the figures are for, so "Credit given" is never ambiguous.
    const isToday = date === today;
    const when = isToday ? 'today' : `on ${formatShortDate(date)}`;
    const labels = {
        credit: `Credit given ${when}`,
        recovered: `Recovered ${when}`,
        owes: isToday ? 'Owes till now' : `Owes till ${formatShortDate(date)}`,
    };

    const changeView = (value) => { setView(value); setPage(1); };
    const isCredit = view === 'credit';
    const isRecovery = view === 'recovery';
    // A salesperson sees no per-customer ledger link (read-only; their ledger lives on the Customer Credit page).
    const columns = (view ? 6 : 5) - (salesperson ? 1 : 0);

    const { rows, totals, total_outstanding: totalOutstanding, total_advance: totalAdvance, pagination } = summary;

    return (
        <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <Link to={backTo} className="inline-flex items-center text-sm text-blue-600 hover:text-blue-800">
                    <ArrowLeft className="w-4 h-4 mr-1" /> {backLabel}
                </Link>
                {!salesperson && (
                    <Link to="/customers/daily-summary/salespersons" className="text-sm font-medium text-indigo-700 hover:text-indigo-900">
                        View by salesperson →
                    </Link>
                )}
            </div>

            <div className="bg-slate-50/80 rounded-xl shadow-sm border border-slate-200 p-4 md:p-6 flex flex-col sm:flex-row gap-4 sm:justify-between sm:items-end">
                <div>
                    <h2 className="text-2xl md:text-3xl font-extrabold text-gray-900 tracking-tight">Daily Summary</h2>
                    <p className="text-sm text-gray-500 mt-1">{date === today ? 'Today · ' : ''}{formatDateDisplay(date, { timeZone: 'UTC' })}</p>
                </div>
                <div className="flex items-end gap-3">
                    <div>
                        <label htmlFor="summary-date" className="block text-xs font-semibold text-gray-600 uppercase tracking-wide">Date</label>
                        <input
                            id="summary-date"
                            type="date"
                            max={today}
                            value={date}
                            // An emptied picker would send no date; keep the last valid one instead. `max` is not
                            // enforced by every browser (iPad Safari), so a future date becomes today here.
                            onChange={(e) => {
                                const value = e.target.value;
                                if (!value) return;
                                if (value > today) setNotification({ type: 'info', message: "Future dates can't be selected. Showing today instead." });
                                setDate(value > today ? today : value);
                                setPage(1);
                            }}
                            className="mt-1 block border border-gray-300 rounded-md shadow-sm p-2 text-sm bg-white"
                        />
                    </div>
                    {date !== today && (
                        <button type="button" onClick={() => { setDate(today); setPage(1); }}
                            className="px-3 py-2 text-sm font-medium border border-gray-300 rounded-md text-gray-700 hover:bg-gray-50">
                            Today
                        </button>
                    )}
                </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <button type="button" aria-pressed={isCredit} onClick={() => changeView(isCredit ? '' : 'credit')}
                    className={`text-left bg-white rounded-xl shadow-sm border p-4 md:p-6 hover:bg-red-50/40 ${isCredit ? 'border-red-500 ring-2 ring-red-200' : 'border-gray-200'}`}>
                    <p className="text-sm font-medium text-gray-500">{labels.credit}</p>
                    <p className="text-2xl md:text-3xl font-extrabold text-red-600 mt-1">{formatRupees(totals.credit_given)}</p>
                </button>
                <button type="button" aria-pressed={isRecovery} onClick={() => changeView(isRecovery ? '' : 'recovery')}
                    className={`text-left bg-white rounded-xl shadow-sm border p-4 md:p-6 hover:bg-green-50/40 ${isRecovery ? 'border-green-500 ring-2 ring-green-200' : 'border-gray-200'}`}>
                    <p className="text-sm font-medium text-gray-500">{labels.recovered}</p>
                    <p className="text-2xl md:text-3xl font-extrabold text-green-600 mt-1">{formatRupees(totals.recovered)}</p>
                </button>
                <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-4 md:p-6">
                    <p className="text-sm font-medium text-gray-500">Total outstanding (all customers)</p>
                    <p className="text-2xl md:text-3xl font-extrabold text-gray-900 mt-1">{formatRupees(totalOutstanding)}</p>
                    {totalAdvance > 0 && <p className="text-sm font-semibold text-purple-600 mt-1">Advance held {formatRupees(totalAdvance)}</p>}
                </div>
            </div>

            <div className="flex gap-2" role="group" aria-label="Summary view">
                {VIEWS.map(v => (
                    <button key={v.value} type="button" aria-pressed={view === v.value} onClick={() => changeView(v.value)}
                        className={`flex-1 sm:flex-none px-4 py-2 text-sm font-semibold rounded-lg ${view === v.value ? 'bg-blue-600 text-white' : 'bg-white border border-gray-300 text-gray-600 hover:bg-gray-50'}`}>
                        {v.label}
                    </button>
                ))}
            </div>

            <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-x-auto">
                <table className="min-w-full divide-y divide-gray-200">
                    <thead className="bg-blue-50 border-b border-blue-100">
                        <tr>
                            <th className={`${HEAD} text-left`}>Customer</th>
                            {!isRecovery && <th className={`${HEAD} text-right`}>{labels.credit}</th>}
                            {!isCredit && <th className={`${HEAD} text-right`}>{labels.recovered}</th>}
                            {isCredit && <th className={`${HEAD} text-left`}>Products</th>}
                            {isRecovery && <th className={`${HEAD} text-left`}>Mode</th>}
                            {view && <th className={`${HEAD} text-left`}>Added by</th>}
                            <th className={`${HEAD} text-right`}>{labels.owes}</th>
                            {!salesperson && <th className="px-2 sm:px-4 py-3 text-center text-xs font-bold text-blue-800 uppercase tracking-wide align-bottom"><span className="sr-only sm:not-sr-only">Ledger</span></th>}
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200">
                        {loading && (
                            <tr><td colSpan={columns}><InlineLoader message="Loading summary…" /></td></tr>
                        )}
                        {!loading && rows.length === 0 && (
                            <tr><td colSpan={columns} className="px-6 py-8 text-center text-gray-500">
                                {isCredit ? 'No credit given on this day' : isRecovery ? 'No payments received on this day' : 'No credit given or payments received on this day'}
                            </td></tr>
                        )}
                        {!loading && rows.map((r) => (
                            <tr key={r.customer_id} className="hover:bg-gray-50">
                                <td className="px-3 md:px-6 py-3 sm:py-4 text-xs sm:text-sm">
                                    <div className="font-medium text-gray-900">{r.name}</div>
                                    {r.mobile && <div className="text-[11px] sm:text-xs text-gray-500">{r.mobile}</div>}
                                </td>
                                {!isRecovery && (
                                    <td className={`${CELL} ${r.credit_given > 0 ? 'font-semibold text-red-600' : 'text-gray-400'}`}>
                                        {r.credit_given > 0 ? formatRupees(r.credit_given) : '—'}
                                    </td>
                                )}
                                {!isCredit && (
                                    <td className={`${CELL} ${r.recovered > 0 ? 'font-semibold text-green-600' : 'text-gray-400'}`}>
                                        {r.recovered > 0 ? formatRupees(r.recovered) : '—'}
                                    </td>
                                )}
                                {isCredit && (
                                    <td className="px-3 md:px-6 py-3 sm:py-4 text-xs sm:text-sm">
                                        {(r.products || []).length === 0 ? <span className="text-gray-400">—</span> : (
                                            <div className="flex flex-wrap gap-1">
                                                {r.products.map(p => (
                                                    <span key={p.id} className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 text-[11px] sm:text-xs whitespace-nowrap">{formatProduct(p)}</span>
                                                ))}
                                            </div>
                                        )}
                                    </td>
                                )}
                                {isRecovery && (
                                    <td className="px-3 md:px-6 py-3 sm:py-4 text-xs sm:text-sm text-gray-700 whitespace-nowrap">
                                        {(r.payment_modes || []).map(m => MODE_LABELS[m] || m).join(', ') || '—'}
                                    </td>
                                )}
                                {view && (
                                    <td className="px-3 md:px-6 py-3 sm:py-4 text-xs sm:text-sm whitespace-nowrap">
                                        {(r.added_by || []).length === 0 ? <span className="text-gray-400">—</span> : r.added_by.map(n => (
                                            <span key={n} className="mr-1 px-2 py-0.5 rounded-full bg-purple-100 text-purple-800 text-[11px] sm:text-xs">{n}</span>
                                        ))}
                                    </td>
                                )}
                                <td className={`${CELL} font-semibold ${balanceTextClass(r.balance_owed)}`}>
                                    {formatBalance(r.balance_owed)}
                                </td>
                                {!salesperson && <td className="px-2 sm:px-4 py-3 sm:py-4 text-center">
                                    <Link to={`/customers/${r.customer_id}`} className="inline-flex text-blue-600 hover:text-blue-900"
                                        title={`Open ledger for ${r.name}`} aria-label={`Open ledger for ${r.name}`}>
                                        <BookOpen className="w-4 h-4 sm:w-5 sm:h-5" />
                                    </Link>
                                </td>}
                            </tr>
                        ))}
                    </tbody>
                    {!loading && rows.length > 0 && (
                        <tfoot className="bg-gray-50 border-t-2 border-gray-200">
                            <tr>
                                <th scope="row" className="px-3 md:px-6 py-3 text-left text-xs sm:text-sm font-bold text-gray-700">
                                    Total ({pagination?.total ?? rows.length} {(pagination?.total ?? rows.length) === 1 ? 'customer' : 'customers'})
                                </th>
                                {!isRecovery && <td className={`${CELL} py-3 font-bold text-red-600`}>{formatRupees(totals.credit_given)}</td>}
                                {!isCredit && <td className={`${CELL} py-3 font-bold text-green-600`}>{formatRupees(totals.recovered)}</td>}
                                {view && <td colSpan="2" />}
                                <td className={`${CELL} py-3 font-bold text-gray-900`}>{formatRupees(totals.balance_owed)}</td>
                                {!salesperson && <td />}
                            </tr>
                        </tfoot>
                    )}
                </table>
            </div>

            {!loading && <Pagination pagination={pagination} onPageChange={setPage} noun="customers" />}

            {notification && (
                <Notification type={notification.type} message={notification.message} onClose={() => setNotification(null)} />
            )}
        </div>
    );
};

export default CustomerDailySummary;
