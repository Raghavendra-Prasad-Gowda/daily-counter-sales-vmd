import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import api from '../api/axios';
import { useLatestRequest } from '../utils/useLatestRequest';
import { ArrowLeft } from 'lucide-react';
import Notification from '../components/Notification';
import Pagination from '../components/Pagination';
import { getIndiaDate, formatDateDisplay, formatShortDate } from '../utils/dateUtils';
import PageHeader from '../components/PageHeader';
import { errorMessage } from '../utils/apiError';
import SummaryDate from '../components/dailySummary/SummaryDate';
import SummaryCards from '../components/dailySummary/SummaryCards';
import SummaryTable from '../components/dailySummary/SummaryTable';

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
            setNotification({ type: 'error', message: errorMessage(err, 'Failed to load the daily summary. Please try again.') });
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

            <PageHeader title="Daily Summary" subtitle={<>{date === today ? 'Today · ' : ''}{formatDateDisplay(date, { timeZone: 'UTC' })}</>}>
                <SummaryDate date={date} today={today} onChange={(value) => { setDate(value); setPage(1); }}
                    onFutureDate={() => setNotification({ type: 'info', message: "Future dates can't be selected. Showing today instead." })} />
            </PageHeader>

            <SummaryCards labels={labels} totals={totals} totalOutstanding={totalOutstanding} totalAdvance={totalAdvance} view={view} onView={changeView} />

            <div className="flex gap-2" role="group" aria-label="Summary view">
                {VIEWS.map(v => (
                    <button key={v.value} type="button" aria-pressed={view === v.value} onClick={() => changeView(v.value)}
                        className={`flex-1 sm:flex-none px-4 py-2 text-sm font-semibold rounded-lg ${view === v.value ? 'bg-blue-600 text-white' : 'bg-white border border-gray-300 text-gray-600 hover:bg-gray-50'}`}>
                        {v.label}
                    </button>
                ))}
            </div>

            <SummaryTable rows={rows} totals={totals} pagination={pagination} loading={loading} view={view} salesperson={salesperson} labels={labels} />

            {!loading && <Pagination pagination={pagination} onPageChange={setPage} noun="customers" />}

            {notification && (
                <Notification type={notification.type} message={notification.message} onClose={() => setNotification(null)} />
            )}
        </div>
    );
};

export default CustomerDailySummary;
