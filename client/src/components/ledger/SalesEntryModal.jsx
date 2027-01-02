import Modal from '../Modal';
import ModalActions from '../ModalActions';
import ProductPicker from '../ProductPicker';
import { formatRupees, PAYMENT_MODES } from '../../utils/constants';
import { getIndiaDate } from '../../utils/dateUtils';
import { FIELD_CLASS } from '../../utils/formStyles';

/** The salesperson's dialog for a payment or credit: date first, and closed when that date is locked. */
const SalesEntryModal = ({ customerName, entryType, editing, form, setForm, balance, owed, excess, dateLocked, products, submitting, onSubmit, onClose }) => (
    <Modal title={editing ? (entryType === 'PAYMENT' ? 'Edit Payment' : 'Edit Credit') : (entryType === 'PAYMENT' ? 'Record Payment' : 'Add Credit')} subtitle={<>{customerName}
            {entryType === 'PAYMENT' && ` — ${balance < 0 ? `advance held ${formatRupees(-balance)}` : owed > 0 ? `owes ${formatRupees(owed)}` : 'owes nothing'}`}</>} onClose={onClose}>
    <form onSubmit={onSubmit} className="space-y-4">
            <div>
                <label htmlFor="sales-entry-date" className="block text-sm font-medium text-gray-700">Date</label>
                <input
                    id="sales-entry-date" type="date" max={getIndiaDate()}
                    value={form.entry_date} onChange={e => setForm({ ...form, entry_date: e.target.value })}
                    className={FIELD_CLASS} required
                />
                {dateLocked && (
                    <p role="alert" className="mt-1 text-sm font-medium text-red-700">This date is locked. Pick another date or contact admin.</p>
                )}
            </div>
            <div>
                <label className="block text-sm font-medium text-gray-700">Amount (₹)</label>
                <input
                    type="number" inputMode="decimal" min="0.01" step="0.01"
                    value={form.amount} onChange={e => setForm({ ...form, amount: e.target.value })}
                    className={FIELD_CLASS} required autoFocus
                />
                {entryType === 'PAYMENT' && owed > 0 && (
                    <button type="button" onClick={() => setForm({ ...form, amount: String(owed) })}
                        className="mt-2 px-3 py-1.5 text-sm font-semibold rounded-md border border-green-600 text-green-700 hover:bg-green-50">
                        Full amount {formatRupees(owed)}
                    </button>
                )}
            </div>
            {excess > 0 && (
                <p className="p-3 rounded-md border border-purple-200 bg-purple-50 text-sm font-medium text-purple-900" aria-live="polite">
                    {owed > 0
                        ? `${formatRupees(excess)} is more than the ${formatRupees(owed)} owed. The extra ${formatRupees(excess)} will be saved as advance.`
                        : `Nothing is owed. The whole ${formatRupees(excess)} will be saved as advance.`}
                </p>
            )}
            {entryType === 'PAYMENT' ? (
                <div>
                    <label className="block text-sm font-medium text-gray-700">Payment mode</label>
                    <select value={form.payment_mode} onChange={e => setForm({ ...form, payment_mode: e.target.value })}
                        className={FIELD_CLASS}>
                        {PAYMENT_MODES.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
                    </select>
                </div>
            ) : (
                <ProductPicker products={products} value={form.products} onChange={items => setForm({ ...form, products: items })} />
            )}
            <div>
                <label className="block text-sm font-medium text-gray-700">Note (optional)</label>
                <textarea rows={3} maxLength={2000} value={form.note} onChange={e => setForm({ ...form, note: e.target.value })}
                    className={`${FIELD_CLASS} resize-y`} />
            </div>
            <p className="text-xs text-gray-500">{editing ? 'You can move it to another date that is open for you.' : 'You can edit or delete it while its date is open for you.'}</p>
            <ModalActions onCancel={onClose} disabled={submitting || dateLocked} />
        </form>
</Modal>
);

export default SalesEntryModal;
