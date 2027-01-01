const TONES = {
    primary: 'bg-blue-600 hover:bg-blue-700',
    danger: 'bg-red-600 hover:bg-red-700'
};

/**
 * Footer of every dialog: Cancel on the left of the action button, both right-aligned.
 * Without `onSubmit` the action button submits the surrounding form.
 */
const ModalActions = ({ onCancel, onSubmit, submitLabel = 'Save', cancelLabel = 'Cancel', disabled = false, cancelDisabled = false, danger = false }) => (
    <div className="flex justify-end gap-3 mt-6">
        <button type="button" onClick={onCancel} disabled={cancelDisabled}
            className="px-4 py-2 text-sm font-medium text-gray-700 border border-gray-300 rounded-lg hover:bg-gray-50 disabled:opacity-50">
            {cancelLabel}
        </button>
        <button type={onSubmit ? 'button' : 'submit'} onClick={onSubmit} disabled={disabled}
            className={`inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white rounded-lg disabled:opacity-50 disabled:cursor-not-allowed ${danger ? TONES.danger : TONES.primary}`}>
            {submitLabel}
        </button>
    </div>
);

export default ModalActions;
