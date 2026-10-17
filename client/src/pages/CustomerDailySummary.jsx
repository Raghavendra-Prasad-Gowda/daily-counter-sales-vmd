import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import api from '../api/axios';
import { ArrowLeft, BookOpen } from 'lucide-react';
import Notification from '../components/Notification';
import { formatRupees } from '../utils/constants';
import { getIndiaDate, formatDateDisplay, formatShortDate } from '../utils/dateUtils';

const EMPTY_SUMMARY = {
    rows: [],
    totals: { credit_given: 0, recovered: 0, balance_owed: 0 },
    total_outstanding: 0,
};

// One labelled amount inside a customer card. Zero credit/recovery shows a dash so only real activity stands out.
const Stat = ({ label, value, tone, strong = false, dashWhenZero = false }) => (
    <div className="rounded-lg bg-gray-50 px-1 sm:px-2 py-2">
        <dt className="text-[11px] sm:text-xs font-medium text-gray-500 leading-tight">{label}</dt>
        <dd className={`mt-1 text-sm sm:text-base whitespace-nowrap ${dashWhenZero && !(value > 0) ? 'text-gray-400' : `${tone} ${strong ? 'font-bold' : 'font-semibold'}`}`}>
            {dashWhenZero && !(value > 0) ? '—' : formatRupees(value)}
        </dd>
    </div>
);

/**
 * Admin-only daily view: for one day (today by default) how much credit was given to and recovered
 * from each customer who had activity, and what each of them owes as of the end of that day.
 */
const CustomerDailySummary = () => {
    const today = getIndiaDate();
    const [date, setDate] = useState(today);
    const [summary, setSummary] = useState(EMPTY_SUMMARY);
    const [loading, setLoading] = useState(true);
    const [notification, setNotification] = useState(null);

    const fetchSummary = useCallback(async () => {
        setLoading(true);
        try {
            const res = await api.get('/api/customers/daily-summary', { params: { date } });
            setSummary({ ...EMPTY_SUMMARY, ...res.data });
        } catch (err) {
            setSummary(EMPTY_SUMMARY);
            setNotification({ type: 'error', message: err.response?.data?.message || 'Failed to load the daily summary. Please try again.' });
        } finally {
            setLoading(false);
        }
    }, [date]);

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

    const { rows, totals, total_outstanding: totalOutstanding } = summary;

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
                            onChange={(e) => e.target.value && setDate(e.target.value)}
                            className="mt-1 block border border-gray-300 rounded-md shadow-sm p-2 text-sm bg-white"
                        />
                    </div>
                    {date !== today && (
                        <button type="button" onClick={() => setDate(today)}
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
                </div>
            </div>

            <div className="space-y-3">
                {loading && (
                    <div className="bg-white rounded-xl border border-gray-200 px-6 py-8 text-center text-gray-500">Loading…</div>
                )}
                {!loading && rows.length === 0 && (
                    <div className="bg-white rounded-xl border border-gray-200 px-6 py-8 text-center text-gray-500">No credit given or payments received on this day</div>
                )}
                {!loading && rows.map((r) => (
                    <div key={r.customer_id} className="bg-white rounded-xl shadow-sm border border-gray-200 p-4">
                        <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                                <div className="font-semibold text-gray-900 truncate">{r.name}</div>
                                {r.mobile && <div className="text-xs text-gray-500">{r.mobile}</div>}
                            </div>
                            <Link to={`/customers/${r.customer_id}`}
                                className="shrink-0 inline-flex items-center gap-1 text-sm font-medium text-blue-600 hover:text-blue-900"
                                title={`Open ledger for ${r.name}`} aria-label={`Open ledger for ${r.name}`}>
                                <BookOpen className="w-4 h-4" /> Ledger
                            </Link>
                        </div>
                        <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
                            <Stat label={labels.credit} value={r.credit_given} tone="text-red-600" dashWhenZero />
                            <Stat label={labels.recovered} value={r.recovered} tone="text-green-600" dashWhenZero />
                            <Stat label={labels.owes} value={r.balance_owed} tone={r.balance_owed > 0 ? 'text-red-600' : 'text-green-600'} strong />
                        </dl>
                    </div>
                ))}
                {!loading && rows.length > 0 && (
                    <div className="bg-slate-50 rounded-xl border-2 border-gray-200 p-4">
                        <div className="text-sm font-bold text-gray-700">Total ({rows.length} {rows.length === 1 ? 'customer' : 'customers'})</div>
                        <dl className="mt-3 grid grid-cols-3 gap-2 text-center">
                            <Stat label={labels.credit} value={totals.credit_given} tone="text-red-600" strong />
                            <Stat label={labels.recovered} value={totals.recovered} tone="text-green-600" strong />
                            <Stat label={labels.owes} value={totals.balance_owed} tone="text-gray-900" strong />
                        </dl>
                    </div>
                )}
            </div>

            {notification && (
                <Notification type={notification.type} message={notification.message} onClose={() => setNotification(null)} />
            )}
        </div>
    );
};

export default CustomerDailySummary;
