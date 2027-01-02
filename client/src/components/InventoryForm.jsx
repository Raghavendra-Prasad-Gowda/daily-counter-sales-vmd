import { useState, useEffect } from 'react';
import api from '../api/axios';
import { AlertCircle } from 'lucide-react';
import { PointerSensor, useSensor, useSensors } from '@dnd-kit/core';
import ConfirmationModal from './ConfirmationModal';
import Notification from './Notification';
import BusyOverlay from './BusyOverlay';
import StockActions from './stock/StockActions';
import StockTable from './stock/StockTable';
import { useStockSheet } from '../hooks/useStockSheet';
import { useLayoutEditor } from '../hooks/useLayoutEditor';
import { buildItems, calculateRow, grandTotals, hasNegativeValues } from '../utils/stockMath';

const InventoryForm = ({
    date,
    lockStatus = null,           // day-level lock
    shiftLocked = false,         // shift-level lock (finalized)
    userShift = null,            // the logged-in user's shift object (or null for admin)
    prevShiftFinalized = true,   // false blocks the Finalize button (5AM always true)
    onTotalCalculated = () => { },
    onSave = null,
    enableDragDrop = false,
    hideSaveButton = false,
    onSaveLayout = null,
    showLayoutSaveButton = false,
    renderActionsInBar = false,
    dailyTotal = 0,
    readOnly = false,
    onDirtyChange = () => { }
}) => {
    const [saving, setSaving] = useState(false);
    const [finalizing, setFinalizing] = useState(false);
    const [showSaveConfirm, setShowSaveConfirm] = useState(false);
    const [showFinalizeConfirm, setShowFinalizeConfirm] = useState(false);
    const [showLayoutConfirmation, setShowLayoutConfirmation] = useState(false);
    const [error, setError] = useState('');
    const [success, setSuccess] = useState('');
    const [isDirty, setIsDirty] = useState(false);

    const markClean = () => {
        setIsDirty(false);
        onDirtyChange(false);
    };

    const sheet = useStockSheet({ date, userShift, onLoaded: markClean, onError: setError });
    const { products, setProducts, inventory, setInventory, openingStocks, rates, hasRouteReturn, loading, storedIds,
        categoryOrder, setCategoryOrder, collapsedCategories, setCollapsedCategories } = sheet;
    const { savingLayout, handleDragEnd, saveLayoutOrder } = useLayoutEditor({
        products, setProducts, categoryOrder, setCategoryOrder,
        onSaved: onSaveLayout, onError: setError, onDone: () => setShowLayoutConfirmation(false),
    });

    const sensors = useSensors(
        useSensor(PointerSensor, { activationConstraint: { distance: 8 } })
    );

    const handleInputChange = (productId, field, value) => {
        setInventory(prev => ({
            ...prev,
            [productId]: { ...prev[productId], [field]: value }
        }));
        if (!isDirty) {
            setIsDirty(true);
            onDirtyChange(true);
        }
    };

    const toggleCategory = (cat) => setCollapsedCategories(prev => ({ ...prev, [cat]: !prev[cat] }));
    const setAllCollapsed = (collapsed) =>
        setCollapsedCategories(Object.fromEntries(Object.keys(collapsedCategories).map(c => [c, collapsed])));

    const rowFor = (productId, data) => calculateRow(data, openingStocks[productId], rates[productId], hasRouteReturn);

    // Save keeps the shift open; finalize saves AND locks it permanently.
    const submit = async (finalize, setBusy, done, doneForMs, failed) => {
        setBusy(true);
        setError('');
        try {
            await api.post('/api/inventory/daily', { date, finalize, items: buildItems(products, inventory, storedIds) });
            setSuccess(done);
            markClean();
            setTimeout(() => setSuccess(''), doneForMs);
            if (onSave) onSave();
        } catch (err) {
            const isTimeout = err.code === 'ECONNABORTED' || err.message?.includes('timeout');
            const rawMsg = (typeof err.response?.data === 'object' && err.response.data?.message) || '';
            setError(isTimeout ? 'Server is waking up. Please wait a moment and try again.' : (rawMsg || failed));
        } finally {
            setBusy(false);
        }
    };

    const executeSave = () => submit(false, setSaving,
        'Entries saved. You can continue editing until you Finalize.', 4000, 'Failed to save entries. Please try again.');

    const executeFinalize = () => {
        setShowFinalizeConfirm(false);
        return submit(true, setFinalizing,
            'Entries finalized and submitted! Your shift is now locked.', 6000, 'Failed to finalize entries. Please try again.');
    };

    useEffect(() => {
        if (!loading && onTotalCalculated) {
            const { sales, profit } = grandTotals(products, inventory, openingStocks, rowFor);
            onTotalCalculated({ amount: sales, profit });
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps -- rowFor/onTotalCalculated are recreated each render; the listed inputs are what changes the total
    }, [inventory, products, rates, loading, openingStocks, hasRouteReturn]);

    if (loading) return (
        <div className="flex flex-col items-center justify-center py-16 gap-4">
            <span className="text-5xl animate-bounce">🥛</span>
            <p className="text-blue-700 font-semibold tracking-wide">Loading inventory data…</p>
        </div>
    );

    // Form is disabled when: day-locked, shift finalized, or readOnly
    const isDisabled = lockStatus?.is_locked || shiftLocked || readOnly;

    return (
        <div className="space-y-4">
            {/* Loading / Freeze Overlay — shown while save or finalize is in flight */}
            {(saving || finalizing) && (
                <BusyOverlay message={finalizing ? 'Finalizing shift…' : 'Saving entries…'} tone="text-gray-700" />
            )}

            {error && <Notification type="error" message={error} onClose={() => setError('')} duration={0} />}
            {success && <Notification type="success" message={success} onClose={() => setSuccess('')} duration={0} />}

            {/* Negative value warning */}
            {hasNegativeValues(products, inventory) && (
                <div className="bg-orange-50 border-l-4 border-orange-500 p-4 rounded-xl flex items-center gap-3">
                    <AlertCircle className="w-5 h-5 text-orange-500" />
                    <span className="text-sm font-semibold text-orange-700">
                        Negative values detected (marked in red). Please verify before saving.
                    </span>
                </div>
            )}

            <StockActions inBar={renderActionsInBar} dailyTotal={dailyTotal} onExpandAll={() => setAllCollapsed(false)}
                onCollapseAll={() => setAllCollapsed(true)} canSubmit={!hideSaveButton && !shiftLocked} shiftLocked={shiftLocked}
                saving={saving} finalizing={finalizing} isDisabled={isDisabled} prevShiftFinalized={prevShiftFinalized}
                onSave={() => setShowSaveConfirm(true)} onFinalize={() => setShowFinalizeConfirm(true)}
                onSaveLayout={showLayoutSaveButton ? () => setShowLayoutConfirmation(true) : null} savingLayout={savingLayout} />

            <StockTable sheet={sheet} sensors={sensors} onDragEnd={handleDragEnd} rowFor={rowFor} onInputChange={handleInputChange}
                onToggle={toggleCategory} isDisabled={isDisabled} enableDragDrop={enableDragDrop} userShift={userShift} />

            <ConfirmationModal
                isOpen={showSaveConfirm}
                onClose={() => setShowSaveConfirm(false)}
                onConfirm={executeSave}
                title="Save Entries?"
                message="Your entries will be saved. You can continue editing and save again before finalizing."
                confirmText="Yes, Save"
            />
            <ConfirmationModal
                isOpen={showFinalizeConfirm}
                onClose={() => setShowFinalizeConfirm(false)}
                onConfirm={executeFinalize}
                title="Finalize & Submit Shift?"
                message={<>This will <strong>lock your shift permanently</strong>. You will not be able to make any changes after submission. Only an admin can unlock your shift if you need to make corrections.</>}
                confirmText="Yes, Finalize & Submit"
                cancelText="Cancel — Keep Editing"
            />
            <ConfirmationModal
                isOpen={showLayoutConfirmation}
                onClose={() => setShowLayoutConfirmation(false)}
                onConfirm={saveLayoutOrder}
                title="Save Layout Changes?"
                message="This will update the category and product order for all users."
                confirmText="Yes, Save Layout"
            />
        </div>
    );
};

export default InventoryForm;
