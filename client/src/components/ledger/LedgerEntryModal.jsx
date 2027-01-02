import Modal from '../Modal';
import ModalActions from '../ModalActions';
import ProductPicker from '../ProductPicker';
import { formatRupees, PAYMENT_MODES } from '../../utils/constants';
import { getIndiaDate } from '../../utils/dateUtils';
import { FIELD_CLASS } from '../../utils/formStyles';

const EDIT_LABELS = { OPENING: 'Opening Balance', CREDIT_GIVEN: 'Credit', PAYMENT: 'Payment' };

/** The admin's dialog for recording or editing a payment or credit. The panel owns the values and saves them. */
const LedgerEntryModal = ({ entryType, editing, form, setForm, balance, fullPayment, excess, products, submitting, onSubmit, onClose }) => (
    <Modal title={editing ? `Edit ${EDIT_LABELS[editing.type]}` : (entryType === 'PAYMENT' ? 'Record Payment' : 'Add Credit')} subtitle={entryType === 'PAYMENT' ? <>{balance > 0 ? `Currently owed: ${formatRupees(balance)}`
                    : balance < 0 ? `Advance held: ${formatRupees(-balance)}`
                        : 'Nothing is owed. Anything collected is kept as an advance.'}</> : null} onClose={onClose}>
    <form onSubmit={onSubmit} className="space-y-4">
            <div>
                <label className="block text-sm font-medium text-gray-700">Amount (₹)</label>
                <input
                    type="number" min="0.01" step="0.01"
                    value={form.amount}
                    onChange={e => setForm({ ...form, amount: e.target.value })}
                    className={FIELD_CLASS}
                    required autoFocus
                />
                {entryType === 'PAYMENT' && fullPayment > 0 && (
                    <div className="mt-2 flex flex-wrap gap-2">
                        {[0.5, 0.75].map(share => (
                            <button key={share} type="button" onClick={() => setForm({ ...form, amount: String(Number((fullPayment * share).toFixed(2))) })}
                                className="px-3 py-1.5 text-sm font-semibold rounded-md border border-gray-300 text-gray-700 hover:bg-gray-50">
                                {share * 100}%
                            </button>
                        ))}
                        <button type="button" onClick={() => setForm({ ...form, amount: String(fullPayment) })}
                            className="px-3 py-1.5 text-sm font-semibold rounded-md border border-green-600 text-green-700 hover:bg-green-50">
                            Full amount {formatRupees(fullPayment)}
                        </button>
                    </div>
                )}
                {excess > 0 && (
                    <p className="mt-3 p-3 rounded-md border border-purple-200 bg-purple-50 text-sm font-medium text-purple-900" aria-live="polite">
                        {fullPayment > 0
                            ? `${formatRupees(excess)} is more than the ${formatRupees(fullPayment)} owed. The extra ${formatRupees(excess)} will be saved as advance.`
                            : `Nothing is owed. The whole ${formatRupees(excess)} will be saved as advance.`}
                    </p>
                )}
            </div>
            <div>
                <label className="block text-sm font-medium text-gray-700">Date</label>
                <input
                    type="date" max={getIndiaDate()}
                    value={form.entry_date}
                    onChange={e => setForm({ ...form, entry_date: e.target.value })}
                    className={FIELD_CLASS}
                    required
                />
            </div>
            {entryType === 'PAYMENT' && (
                <div>
                    <label className="block text-sm font-medium text-gray-700">Payment mode</label>
                    <select
                        value={form.payment_mode}
                        onChange={e => setForm({ ...form, payment_mode: e.target.value })}
                        className={FIELD_CLASS}
                    >
                        {PAYMENT_MODES.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
                    </select>
                </div>
            )}
            {entryType !== 'PAYMENT' && (
                <ProductPicker products={products} value={form.products}
                    onChange={items => setForm({ ...form, products: items })} />
            )}
            <div>
                <label className="block text-sm font-medium text-gray-700">Note (optional)</label>
                <textarea
                    rows={5} maxLength={2000}
                    value={form.note}
                    onChange={e => setForm({ ...form, note: e.target.value })}
                    className={`${FIELD_CLASS} resize-y`}
                />
            </div>
            <ModalActions onCancel={onClose} disabled={submitting} />
        </form>
</Modal>
);

export default LedgerEntryModal;
