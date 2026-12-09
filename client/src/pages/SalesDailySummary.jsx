import CustomerDailySummary from './CustomerDailySummary';

// Salesperson Daily Summary: the admin summary view, read from the salesperson endpoint (active customers only, no "Added by", no ledger links).
const SalesDailySummary = () => (
    <CustomerDailySummary endpoint="/api/sales-credit/daily-summary" backTo="/sales-credit" backLabel="Back to customer credit" salesperson />
);

export default SalesDailySummary;
