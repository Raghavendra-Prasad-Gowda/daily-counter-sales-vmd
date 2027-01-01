import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import CustomerCreditReport from '../components/CustomerCreditReport';
import PageHeader from '../components/PageHeader';

// Salesperson "My Credit Report": the credit report over the month so far, limited to the entries that salesperson recorded (the server filters).
const SalesCreditReport = () => (
    <div className="space-y-4">
        <Link to="/sales-credit" className="inline-flex items-center text-sm text-blue-700 hover:underline">
                <ArrowLeft className="w-4 h-4 mr-1" /> Back to customer credit
            </Link>
        <PageHeader title="My Credit Report" subtitle="The credit you gave and the payments you recovered. Starts from the 1st of this month — change the dates to look further back." />
        <CustomerCreditReport endpoint="/api/sales-credit/report" salesperson />
    </div>
);

export default SalesCreditReport;
