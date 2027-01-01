import React from 'react';
import Modal from './Modal';
import ModalActions from './ModalActions';

const ConfirmationModal = ({ isOpen, onClose, onConfirm, title, message, confirmText = 'Confirm', cancelText = 'Cancel', isDanger = false }) => {
    if (!isOpen) return null;

    const confirm = () => {
        onConfirm();
        onClose();
    };

    return (
        <Modal title={title} onClose={onClose}>
            <p className="text-sm text-gray-600 leading-relaxed">{message}</p>
            <ModalActions onCancel={onClose} onSubmit={confirm} submitLabel={confirmText} cancelLabel={cancelText} danger={isDanger} />
        </Modal>
    );
};

export default ConfirmationModal;
