import { Link, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import CustomerLedgerPanel from '../components/CustomerLedgerPanel';

// Full-page ledger for one customer (/customers/:id) — e.g. from the Daily Summary.
const CustomerLedger = () => {
    const { id } = useParams();
    return (
        <div className="space-y-6">
            <Link to="/customers" className="inline-flex items-center text-sm text-blue-600 hover:text-blue-800">
                <ArrowLeft className="w-4 h-4 mr-1" /> Back to customers
            </Link>
            <CustomerLedgerPanel customerId={id} />
        </div>
    );
};

export default CustomerLedger;
