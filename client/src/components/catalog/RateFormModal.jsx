import { getIndiaDate } from '../../utils/dateUtils';
import Modal from '../Modal';
import ModalActions from '../ModalActions';
import { FIELD_CLASS } from '../../utils/formStyles';

const RateFormModal = ({ editing, formData, setFormData, products, isSuperAdmin, submitting, onSubmit, onClose }) => (
    <Modal title={editing ? 'Edit Rate' : 'Add New Rate'} onClose={onClose}>
        <form onSubmit={onSubmit} className="space-y-4">
                <div>
                    <label className="block text-sm font-medium text-gray-700">Product</label>
                    <select
                        value={formData.product_id}
                        onChange={e => setFormData({ ...formData, product_id: e.target.value })}
                        className={FIELD_CLASS}
                        disabled={!!editing}
                        required
                    >
                        <option value="">Select Product</option>
                        {products.map(p => (
                            <option key={p.id} value={p.id}>{p.name}</option>
                        ))}
                    </select>
                </div>
                <div>
                    <label className="block text-sm font-medium text-gray-700">Purchase Price</label>
                    <input
                        type="number"
                        step="0.01"
                        value={formData.purchase_price}
                        onChange={e => setFormData({ ...formData, purchase_price: e.target.value })}
                        className={FIELD_CLASS}
                        required
                    />
                </div>
                <div>
                    <label className="block text-sm font-medium text-gray-700">Selling Price</label>
                    <input
                        type="number"
                        step="0.01"
                        value={formData.selling_price}
                        onChange={e => setFormData({ ...formData, selling_price: e.target.value })}
                        className={FIELD_CLASS}
                        required
                    />
                </div>
                <div>
                    <label className="block text-sm font-medium text-gray-700">Effective Date</label>
                    <input
                        type="date"
                        value={formData.effective_date}
                        onChange={e => setFormData({ ...formData, effective_date: e.target.value })}
                        min={isSuperAdmin ? undefined : getIndiaDate()}
                        max={editing?.is_scheduled ? undefined : getIndiaDate()}
                        className={FIELD_CLASS}
                        required
                    />
                    {!isSuperAdmin && (
                        <p className="mt-1 text-xs text-gray-500">Only super admins can set past dates</p>
                    )}
                </div>
                <ModalActions onCancel={onClose} disabled={submitting} />
            </form>
    </Modal>
);

export default RateFormModal;
