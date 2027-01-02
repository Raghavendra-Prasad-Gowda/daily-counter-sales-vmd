import { useState, useEffect } from 'react';
import api from '../../api/axios';
import Modal from '../Modal';
import ModalActions from '../ModalActions';
import { FIELD_CLASS } from '../../utils/formStyles';

const NAME_CHECK_DEBOUNCE_MS = 300;
// Same normalisation the server applies, so "ravi   kumar" and "Ravi Kumar" are the same name.
const normalizeName = (value) => value.trim().replace(/\s+/g, ' ').toLowerCase();
// Browser-side hint only (optional +, digits, spaces, dashes); the server checks the real 10–15 digit rule.
const MOBILE_PATTERN = '\\s*\\+?[0-9][0-9 \\-]{8,18}[0-9]\\s*'; // surrounding spaces are fine — they are trimmed before sending

/** Add a customer, warning early when the name is taken. `onSubmit` saves and returns the server's refusal, if any. */
const NewCustomerModal = ({ submitting, onSubmit, onClose }) => {
    const [formData, setFormData] = useState({ name: '', mobile: '' });
    const [takenNames, setTakenNames] = useState([]); // normalised names known to belong to an active customer

    // Ask the server (debounced) whether an active customer already has the typed name.
    // The server still enforces it on save; this just tells the person before they press Save.
    useEffect(() => {
        const wanted = normalizeName(formData.name);
        if (!wanted) return undefined;
        let stale = false;
        const timer = setTimeout(async () => {
            try {
                const res = await api.get('/api/customers', { params: { search: formData.name.trim().replace(/\s+/g, ' '), include_inactive: false, limit: 100 } });
                if (!stale && (res.data.customers || []).some(c => c.is_active && normalizeName(c.name) === wanted)) {
                    setTakenNames(names => (names.includes(wanted) ? names : [...names, wanted]));
                }
            } catch {
                // A failed check must not block adding a customer: the server validates again on save.
            }
        }, NAME_CHECK_DEBOUNCE_MS);
        return () => { stale = true; clearTimeout(timer); };
    }, [formData.name]);

    const nameTaken = takenNames.includes(normalizeName(formData.name));

    const submit = async (e) => {
        e.preventDefault();
        if (nameTaken) return;
        const refusal = await onSubmit({ name: formData.name.trim(), mobile: formData.mobile.trim() });
        if (/already exists/i.test(refusal || '')) setTakenNames(names => [...names, normalizeName(formData.name)]);
    };

    return (
        <Modal title="Add New Customer" onClose={onClose}>
            <form onSubmit={submit} className="space-y-4">
                    <div>
                        <label className="block text-sm font-medium text-gray-700">Name</label>
                        <input
                            type="text"
                            value={formData.name}
                            onChange={e => setFormData({ ...formData, name: e.target.value })}
                            className={`mt-1 block w-full border rounded-md shadow-sm p-2 ${nameTaken ? 'border-red-500' : 'border-gray-300'}`}
                            maxLength={255}
                            aria-invalid={nameTaken || undefined}
                            required
                        />
                        {/* Fixed-height slot: the warning appears ~0.5 s after typing, and if it pushed the buttons down
                            while a finger was already on Cancel/Save on a phone, the tap would miss. */}
                        <div className="min-h-[3rem]">
                            {nameTaken && (
                                <p role="alert" className="mt-1 text-sm text-red-600">
                                    A customer named “{formData.name.trim().replace(/\s+/g, ' ')}” already exists. Open them from the list instead.
                                </p>
                            )}
                        </div>
                    </div>
                    <div>
                        <label className="block text-sm font-medium text-gray-700">Mobile</label>
                        <input
                            type="tel"
                            inputMode="tel"
                            value={formData.mobile}
                            onChange={e => setFormData({ ...formData, mobile: e.target.value })}
                            className={FIELD_CLASS}
                            maxLength={20}
                            pattern={MOBILE_PATTERN}
                            title="Enter a valid mobile number (10–15 digits)"
                            required
                        />
                    </div>
                    <ModalActions onCancel={onClose} disabled={submitting || nameTaken} />
                </form>
        </Modal>
    );
};

export default NewCustomerModal;
