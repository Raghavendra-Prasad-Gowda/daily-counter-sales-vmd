import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import api from '../api/axios';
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

const HEAD = 'px-3 md:px-6 py-3 text-[11px] sm:text-xs font-bold text-blue-800 uppercase tracking-wide align-bottom';
const CELL = 'px-3 md:px-6 py-3 sm:py-4 text-xs sm:text-sm text-right whitespace-nowrap';

/**
 * Admin-only daily view: for one day (today by default) how much credit was given to and recovered
 * from each customer who had activity, and what each of them owes as of the end of that day.
 */
const CustomerDailySummary = () => {
    const today = getIndiaDate();
    const [date, setDate] = useState(today);
    const [page, setPage] = useState(1);
    const [summary, setSummary] = useState(EMPTY_SUMMARY);
    const [loading, setLoading] = useState(true);
    const [notification, setNotification] = useState(null);

    const fetchSummary = useCallback(async () => {
        setLoading(true);
        try {
            const res = await api.get('/api/customers/daily-summary', { params: { date, page, limit: PAGE_SIZE } });
            setSummary({ ...EMPTY_SUMMARY, ...res.data });
            // The server clamps a page past the end (e.g. after switching to a shorter day); follow it.
            if (res.data.pagination && res.data.pagination.page !== page) setPage(res.data.pagination.page);
        } catch (err) {
            setSummary(EMPTY_SUMMARY);
            setNotification({ type: 'error', message: err.response?.data?.message || 'Failed to load the daily summary. Please try again.' });
        } finally {
            setLoading(false);
        }
    }, [date, page]);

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

    const { rows, totals, total_outstanding: totalOutstanding, total_advance: totalAdvance, pagination } = summary;

    return (
        <div className="space-y-6">
            <Link to="/customers" className="inline-flex items-center text-sm text-blue-600 hover:text-blue-800">
                <ArrowLeft className="w-4 h-4 mr-1" /> Back to customers
            </Link>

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
                            // An emptied picker would send no date; keep the last valid one instead.
                            onChange={(e) => { if (e.target.value) { setDate(e.target.value); setPage(1); } }}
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
                <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-4 md:p-6">
                    <p className="text-sm font-medium text-gray-500">{labels.credit}</p>
                    <p className="text-2xl md:text-3xl font-extrabold text-red-600 mt-1">{formatRupees(totals.credit_given)}</p>
                </div>
                <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-4 md:p-6">
                    <p className="text-sm font-medium text-gray-500">{labels.recovered}</p>
                    <p className="text-2xl md:text-3xl font-extrabold text-green-600 mt-1">{formatRupees(totals.recovered)}</p>
                </div>
                <div className="bg-white rounded-xl shadow-sm border border-gray-200 p-4 md:p-6">
                    <p className="text-sm font-medium text-gray-500">Total outstanding (all customers)</p>
                    <p className="text-2xl md:text-3xl font-extrabold text-gray-900 mt-1">{formatRupees(totalOutstanding)}</p>
                    {totalAdvance > 0 && <p className="text-sm font-semibold text-purple-600 mt-1">Advance held {formatRupees(totalAdvance)}</p>}
                </div>
            </div>

            <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-x-auto">
                <table className="min-w-full divide-y divide-gray-200">
                    <thead className="bg-blue-50 border-b border-blue-100">
                        <tr>
                            <th className={`${HEAD} text-left`}>Customer</th>
                            <th className={`${HEAD} text-right`}>{labels.credit}</th>
                            <th className={`${HEAD} text-right`}>{labels.recovered}</th>
                            <th className={`${HEAD} text-right`}>{labels.owes}</th>
                            <th className="px-2 sm:px-4 py-3 text-center text-xs font-bold text-blue-800 uppercase tracking-wide align-bottom"><span className="sr-only sm:not-sr-only">Ledger</span></th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-200">
                        {loading && (
                            <tr><td colSpan="5"><InlineLoader message="Loading summary…" /></td></tr>
                        )}
                        {!loading && rows.length === 0 && (
                            <tr><td colSpan="5" className="px-6 py-8 text-center text-gray-500">No credit given or payments received on this day</td></tr>
                        )}
                        {!loading && rows.map((r) => (
                            <tr key={r.customer_id} className="hover:bg-gray-50">
                                <td className="px-3 md:px-6 py-3 sm:py-4 text-xs sm:text-sm">
                                    <div className="font-medium text-gray-900">{r.name}</div>
                                    {r.mobile && <div className="text-[11px] sm:text-xs text-gray-500">{r.mobile}</div>}
                                </td>
                                <td className={`${CELL} ${r.credit_given > 0 ? 'font-semibold text-red-600' : 'text-gray-400'}`}>
                                    {r.credit_given > 0 ? formatRupees(r.credit_given) : '—'}
                                </td>
                                <td className={`${CELL} ${r.recovered > 0 ? 'font-semibold text-green-600' : 'text-gray-400'}`}>
                                    {r.recovered > 0 ? formatRupees(r.recovered) : '—'}
                                </td>
                                <td className={`${CELL} font-semibold ${balanceTextClass(r.balance_owed)}`}>
                                    {formatBalance(r.balance_owed)}
                                </td>
                                <td className="px-2 sm:px-4 py-3 sm:py-4 text-center">
                                    <Link to={`/customers/${r.customer_id}`} className="inline-flex text-blue-600 hover:text-blue-900"
                                        title={`Open ledger for ${r.name}`} aria-label={`Open ledger for ${r.name}`}>
                                        <BookOpen className="w-4 h-4 sm:w-5 sm:h-5" />
                                    </Link>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                    {!loading && rows.length > 0 && (
                        <tfoot className="bg-gray-50 border-t-2 border-gray-200">
                            <tr>
                                <th scope="row" className="px-3 md:px-6 py-3 text-left text-xs sm:text-sm font-bold text-gray-700">
                                    Total ({pagination?.total ?? rows.length} {(pagination?.total ?? rows.length) === 1 ? 'customer' : 'customers'})
                                </th>
                                <td className={`${CELL} py-3 font-bold text-red-600`}>{formatRupees(totals.credit_given)}</td>
                                <td className={`${CELL} py-3 font-bold text-green-600`}>{formatRupees(totals.recovered)}</td>
                                <td className={`${CELL} py-3 font-bold text-gray-900`}>{formatRupees(totals.balance_owed)}</td>
                                <td />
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
