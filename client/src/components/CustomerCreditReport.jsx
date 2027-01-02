import { useState, useEffect, useCallback, useRef } from 'react';
import { AlertCircle } from 'lucide-react';
import api from '../api/axios';
import Notification from './Notification';
import InlineLoader from './InlineLoader';
import { getIndiaDate, getMonthStart, formatShortDate } from '../utils/dateUtils';
import { errorMessage } from '../utils/apiError';
import ReportFilters from './creditReport/ReportFilters';
import ReportResults from './creditReport/ReportResults';

const PAGE_SIZE = 25;
/**
 * Customer credit report: every credit given and payment recovered between two dates — who gave credit to
 * whom, with products, quantities and notes, and what was recovered.
 * Admin opens on today only; a salesperson on the month so far (1st of this India month → today). The range can be changed.
 * Admin (default): a per-salesperson summary with a total row (click a name to filter; one person shows cards instead) and an "added by" filter.
 * `salesperson`: the caller's own entries only (the server enforces it), with no summary,
 * "added by" filter or column; pass the salesperson endpoint as `endpoint`.
 */
const CustomerCreditReport = ({ endpoint = '/api/customers/report', salesperson = false }) => {
    const today = getIndiaDate();
    const [fromDate, setFromDate] = useState(salesperson ? getMonthStart() : today);
    const [toDate, setToDate] = useState(today);
    const [createdBy, setCreatedBy] = useState('');
    const [page, setPage] = useState(1);
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [notification, setNotification] = useState(null);

    const latest = useRef(0); // only the newest request may update the screen

    const fetchReport = useCallback(async () => {
        const mine = ++latest.current;
        setLoading(true);
        try {
            const res = await api.get(endpoint, {
                params: { from: fromDate, to: toDate, page, limit: PAGE_SIZE, ...(createdBy && { created_by: createdBy }) },
            });
            if (mine !== latest.current) return;
            setData(res.data);
            // The server clamps a page past the end (e.g. after narrowing the range); follow it.
            if (res.data.pagination && res.data.pagination.page !== page) setPage(res.data.pagination.page);
        } catch (err) {
            if (mine !== latest.current) return;
            setData(null);
            setNotification({ type: 'error', message: errorMessage(err, 'Failed to load the report. Please try again.') });
        } finally {
            if (mine === latest.current) setLoading(false);
        }
    }, [endpoint, fromDate, toDate, createdBy, page]);

    useEffect(() => {
        fetchReport();
    }, [fetchReport]);

    const changeRange = (from, to) => { setFromDate(from); setToDate(to); setPage(1); };
    const changePerson = (id) => { setCreatedBy(id); setPage(1); };

    const totals = data?.totals || { credit_given: 0, recovered: 0, entries: 0 };
    const people = data?.filter_options?.users || [];
    const selectedName = people.find((u) => String(u.id) === createdBy)?.name;
    const range = fromDate === toDate ? formatShortDate(fromDate) : `${formatShortDate(fromDate)} — ${formatShortDate(toDate)}`;
    const empty = !loading && data !== null && totals.entries === 0;

    return (
        <div className="space-y-5">
            {notification && (
                <Notification type={notification.type} message={notification.message} onClose={() => setNotification(null)} />
            )}

            <ReportFilters fromDate={fromDate} toDate={toDate} today={today} onRange={changeRange} salesperson={salesperson}
                range={range} people={people} createdBy={createdBy} onPerson={changePerson} />

            {loading && (
                <div className="bg-white rounded-2xl border border-gray-200 shadow-md">
                    <InlineLoader message="Loading report…" className="py-16" />
                </div>
            )}

            {empty && (
                <div className="flex flex-col items-center justify-center py-16 text-gray-400 bg-white rounded-2xl border border-gray-200 shadow-md">
                    <AlertCircle className="w-10 h-10 mb-2" />
                    <p className="text-lg font-medium">No credit given or payments received{salesperson ? ' by you' : (selectedName ? ` by ${selectedName}` : '')} in this period.</p>
                </div>
            )}

            {!loading && data !== null && totals.entries > 0 && (
                <ReportResults data={data} totals={totals} salesperson={salesperson} createdBy={createdBy} selectedName={selectedName}
                    range={range} onPerson={changePerson} onPage={setPage} />
            )}
        </div>
    );
};

export default CustomerCreditReport;
