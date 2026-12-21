import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import CustomerCreditReport from '../components/CustomerCreditReport';

// Salesperson "My Credit Report": the credit report over the month so far, limited to the entries that salesperson recorded (the server filters).
const SalesCreditReport = () => (
    <div className="space-y-4">
        <div className="bg-slate-50/80 rounded-xl shadow-sm border border-slate-200 p-3 sm:p-4 md:p-6 space-y-2">
            <Link to="/sales-credit" className="inline-flex items-center text-sm text-blue-700 hover:underline">
                <ArrowLeft className="w-4 h-4 mr-1" /> Back to customer credit
            </Link>
            <h2 className="text-xl sm:text-2xl md:text-3xl font-extrabold text-gray-900 tracking-tight">My Credit Report</h2>
            <p className="text-xs sm:text-sm text-gray-500">The credit you gave and the payments you recovered. Starts from the 1st of this month — change the dates to look further back.</p>
        </div>
        <CustomerCreditReport endpoint="/api/sales-credit/report" salesperson />
    </div>
);

export default SalesCreditReport;
