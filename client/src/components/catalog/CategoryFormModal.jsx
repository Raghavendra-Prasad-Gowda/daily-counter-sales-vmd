import Modal from '../Modal';
import ModalActions from '../ModalActions';
import { FIELD_CLASS } from '../../utils/formStyles';

const CategoryFormModal = ({ editing, formData, setFormData, submitting, onSubmit, onClose }) => (
    <Modal title={editing ? 'Edit Category' : 'Add New Category'} onClose={onClose}>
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
                    <label className="block text-sm font-medium text-gray-700">Description</label>
                    <textarea
                        value={formData.description}
                        onChange={e => setFormData({ ...formData, description: e.target.value })}
                        className={FIELD_CLASS}
                        rows="3"
                    />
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

export default CategoryFormModal;
