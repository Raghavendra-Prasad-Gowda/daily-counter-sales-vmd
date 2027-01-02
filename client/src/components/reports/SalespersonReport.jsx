import { useState, useEffect } from 'react';
import api from '../../api/axios';
import Notification from '../Notification';
import { getYesterday } from '../../utils/dateUtils';
import { buildDateLabel } from './reportDates';
import { SummaryBanner } from './ReportParts';
import PrintSalespersonReport from './PrintSalespersonReport';
import { ReportLoading, ReportEmpty } from './ReportStates';
import SalespersonTable from './SalespersonTable';
import { groupSalespersonProducts } from '../../utils/reportGroups';
import SalespersonControls from './SalespersonControls';
import { useReport } from '../../hooks/useReport';

/** The salespersons to choose from, the first one preselected. */
const useSalespeople = () => {
    const [users, setUsers] = useState([]);
    const [selectedUserId, setSelectedUserId] = useState('');

    useEffect(() => {
        api.get('/api/users')
            .then(res => {
                const nonAdmins = (res.data || []).filter(u => u.role !== 'admin');
                setUsers(nonAdmins);
                if (nonAdmins.length > 0) setSelectedUserId(String(nonAdmins[0].id));
            })
            .catch(() => setUsers([]));
    }, []);

    return { users, selectedUserId, setSelectedUserId };
};

// ─── Salesperson Report ───────────────────────────────────────────────────────
const SalespersonReport = () => {
    const yesterday = getYesterday();
    const [fromDate, setFromDate] = useState(yesterday);
    const [toDate, setToDate] = useState(yesterday);
    const [notification, setNotification] = useState(null);
    const { users, selectedUserId, setSelectedUserId } = useSalespeople();


    const isSingleDay = fromDate === toDate;
    const dateLabel = buildDateLabel(fromDate, toDate);
    const selectedUser = users.find(u => String(u.id) === selectedUserId);
    const { data, loading } = useReport(`/api/reports/salespersons/${fromDate}/${toDate}`,
        selectedUserId ? `${fromDate}|${toDate}|${selectedUserId}` : null, (message) => setNotification({ type: 'error', message }));


    const sp = data?.salespersons?.find(s => String(s.userId) === selectedUserId);

    const grouped = groupSalespersonProducts(sp?.products);

    const hasData = grouped.length > 0;

    return (
        <div className="space-y-5">
            {notification && (
                <Notification type={notification.type} message={notification.message} onClose={() => setNotification(null)} />
            )}

            {/* ── Screen UI (hidden in print) ── */}
            <div className="no-print space-y-5">
                <SalespersonControls fromDate={fromDate} toDate={toDate} maxDate={yesterday} onRange={(f, t) => { setFromDate(f); setToDate(t); }}
                    users={users} selectedUserId={selectedUserId} onUser={setSelectedUserId} selectedUser={selectedUser} dateLabel={dateLabel} />

                {!loading && hasData && (
                    <SummaryBanner
                        title={`${selectedUser?.username} — Summary`}
                        totalSales={sp.totalSales}
                        totalProfit={sp.totalProfit}
                        meta={isSingleDay ? '1 day' : `${data?.days || ''} days`}
                    />
                )}

                {loading && <ReportLoading />}

                {!loading && !hasData && data !== null && selectedUserId && (
                    <ReportEmpty>No sales data for {selectedUser?.username}.</ReportEmpty>
                )}

                {!loading && hasData && <SalespersonTable grouped={grouped} />}
            </div>

            {/* ── Print-only clean report ── */}
            {!loading && hasData && (
                <PrintSalespersonReport
                    sp={sp}
                    grouped={grouped}
                    dateLabel={dateLabel}
                    username={selectedUser?.username}
                />
            )}
        </div>
    );
};

export default SalespersonReport;
