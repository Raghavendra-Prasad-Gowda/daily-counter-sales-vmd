import { useState } from 'react';
import Modal from '../Modal';
import ModalActions from '../ModalActions';
import { MIN_PASSWORD_LENGTH } from '../../utils/constants';
import { FIELD_CLASS } from '../../utils/formStyles';

/** A new password for someone else's account. `onSubmit(password)` does the saving. */
const ResetPasswordModal = ({ submitting, onSubmit, onClose }) => {
    const [password, setPassword] = useState('');

    const submit = (e) => {
        e.preventDefault();
        onSubmit(password);
    };

    return (
        <Modal title="Reset Password" onClose={onClose}>
            <form onSubmit={submit} className="space-y-4">
                <div>
                    <label className="block text-sm font-medium text-gray-700">New Password</label>
                    <input
                        type="password"
                        value={password}
                        onChange={e => setPassword(e.target.value)}
                        className={FIELD_CLASS}
                        required
                        minLength={MIN_PASSWORD_LENGTH}
                        placeholder="Enter new password"
                    />
                </div>
                <ModalActions onCancel={onClose} disabled={submitting} submitLabel="Reset Password" />
            </form>
        </Modal>
    );
};

export default ResetPasswordModal;
