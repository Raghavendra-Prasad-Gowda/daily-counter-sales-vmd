import { Link } from 'react-router-dom';
import { CheckCircle } from 'lucide-react';
import { formatRupees } from '../../utils/constants';

const BulkSaved = ({ title, total, home, onMore }) => (
    <div role="status" className="bg-white rounded-xl border border-gray-200 shadow-sm p-10 text-center space-y-3">
        <CheckCircle className="w-16 h-16 mx-auto text-green-600" />
        <h2 className="text-2xl font-extrabold text-gray-900">{title}</h2>
        <p className="text-gray-600">{formatRupees(total)}</p>
        <div className="flex justify-center gap-3 pt-2">
            <Link to={home} className="min-h-[48px] px-5 flex items-center rounded-lg border border-gray-300 font-semibold text-gray-700">Back to Customer Credit</Link>
            <button type="button" onClick={onMore} className="min-h-[48px] px-6 rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-700">Enter more</button>
        </div>
    </div>
);

export default BulkSaved;
