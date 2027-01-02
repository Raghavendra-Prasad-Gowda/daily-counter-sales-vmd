import Modal from '../Modal';
import ModalActions from '../ModalActions';
import { FIELD_CLASS } from '../../utils/formStyles';

const ProductFormModal = ({ editing, formData, setFormData, categories, submitting, onSubmit, onClose }) => (
    <Modal title={editing ? 'Edit Product' : 'Add New Product'} onClose={onClose}>
        <form onSubmit={onSubmit} className="space-y-4">
                <div>
                    <label className="block text-sm font-medium text-gray-700">Name</label>
                    <input
                        type="text"
                        value={formData.name}
                        onChange={e => setFormData({ ...formData, name: e.target.value })}
                        className={FIELD_CLASS}
                        required
                    />
                </div>
                <div>
                    <label className="block text-sm font-medium text-gray-700">Category</label>
                    <select
                        value={formData.category_id}
                        onChange={e => setFormData({ ...formData, category_id: e.target.value })}
                        className={FIELD_CLASS}
                    >
                        <option value="">Select a category</option>
                        {categories.map(cat => (
                            <option key={cat.id} value={cat.id}>{cat.name}</option>
                        ))}
                    </select>
                </div>
                <div>
                    <label className="block text-sm font-medium text-gray-700">Type</label>
                    <input
                        type="text"
                        value={formData.type}
                        onChange={e => setFormData({ ...formData, type: e.target.value })}
                        className={FIELD_CLASS}
                    />
                </div>
                <div>
                    <label className="block text-sm font-medium text-gray-700">Unit</label>
                    <select
                        value={formData.unit}
                        onChange={e => setFormData({ ...formData, unit: e.target.value })}
                        className={FIELD_CLASS}
                    >
                        <option value="Liters">Liters</option>
                        <option value="Grams">Grams</option>
                        <option value="Kilograms">Kilograms</option>
                        <option value="Pieces">Pieces</option>
                        <option value="Packets">Packets</option>
                    </select>
                </div>
                {editing && (
                    <div className="flex items-center">
                        <input
                            type="checkbox"
                            checked={formData.is_active}
                            onChange={e => setFormData({ ...formData, is_active: e.target.checked })}
                            className="h-4 w-4 text-blue-600 focus:ring-blue-500 border-gray-300 rounded"
                        />
                        <label className="ml-2 block text-sm text-gray-900">Active</label>
                    </div>
                )}
                <ModalActions onCancel={onClose} disabled={submitting} />
            </form>
    </Modal>
);

export default ProductFormModal;
