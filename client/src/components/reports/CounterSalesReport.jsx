import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Calendar } from 'lucide-react';
import Notification from '../Notification';
import DateRangePicker from '../DateRangePicker';
import { getIndiaDate, getYesterday } from '../../utils/dateUtils';
import { buildDateLabel } from './reportDates';
import { SummaryBanner } from './ReportParts';
import PrintCounterReport from './PrintCounterReport';
import { ReportLoading, ReportEmpty, PrintButton } from './ReportStates';
import CounterTable from './CounterTable';
import { groupCounterItems } from '../../utils/reportGroups';
import { useReport } from '../../hooks/useReport';

/** Yesterday, or the day the Dashboard linked to with ?date= (which may be today, past the picker's usual stop). */
const useLinkedDate = () => {
    const yesterday = getYesterday();
    // The Dashboard links here with ?date=; that day may be today, which the picker otherwise stops short of
    const [searchParams] = useSearchParams();
    const linked = searchParams.get('date');
    const linkedDate = /^\d{4}-\d{2}-\d{2}$/.test(linked ?? '') && linked <= getIndiaDate() ? linked : null;
    const maxDate = linkedDate && linkedDate > yesterday ? linkedDate : yesterday;
    return { initialDate: linkedDate ?? yesterday, maxDate };
};

// ─── Counter Sales Report ─────────────────────────────────────────────────────
const CounterSalesReport = () => {
    const { initialDate, maxDate } = useLinkedDate();
    const [fromDate, setFromDate] = useState(initialDate);
    const [toDate, setToDate] = useState(initialDate);
    const [notification, setNotification] = useState(null);

    const isSingleDay = fromDate === toDate;
    const dateLabel = buildDateLabel(fromDate, toDate);
    const url = isSingleDay ? `/api/reports/daily/${fromDate}` : `/api/reports/daily/${fromDate}/${toDate}`;
    const { data, loading } = useReport(url, `${fromDate}|${toDate}`, (message) => setNotification({ type: 'error', message }));


    const grouped = groupCounterItems(data?.items);

    const hasData = grouped.length > 0;

    return (
        <div className="space-y-5">
            {notification && (
                <Notification type={notification.type} message={notification.message} onClose={() => setNotification(null)} />
            )}

            {/* ── Screen UI (hidden in print) ── */}
            <div className="no-print space-y-5">
                {/* Controls */}
                <div className="bg-slate-50/80 backdrop-blur-sm rounded-xl shadow-sm border border-slate-200 p-5">
                    <div className="flex flex-col md:flex-row md:items-center gap-4 flex-wrap">
                        <DateRangePicker
                            fromDate={fromDate} toDate={toDate} maxDate={maxDate}
                            onChange={(f, t) => { setFromDate(f); setToDate(t); }}
                        />
                        <div className="flex items-center gap-2 px-4 py-2 bg-amber-50 border border-amber-200 rounded-full text-amber-800 text-sm font-medium min-h-[44px]">
                            <Calendar className="w-4 h-4" />
                            {dateLabel}
                        </div>
                        <PrintButton />
                    </div>
                </div>

                {!loading && hasData && (
                    <SummaryBanner
                        title="Period Summary"
                        totalSales={data.totalAmount}
                        totalProfit={data.totalProfit}
                        meta={isSingleDay ? '1 day' : `${data.days || ''} days`}
                    />
                )}

                {loading && <ReportLoading />}

                {!loading && !hasData && data !== null && (
                    <ReportEmpty>No data found for this period.</ReportEmpty>
                )}

                {!loading && hasData && <CounterTable grouped={grouped} isSingleDay={isSingleDay} />}
            </div>

            {/* ── Print-only clean report ── */}
            {!loading && hasData && (
                <PrintCounterReport
                    data={data}
                    grouped={grouped}
                    dateLabel={dateLabel}
                    isSingleDay={isSingleDay}
                />
            )}
        </div>
    );
};

export default CounterSalesReport;
