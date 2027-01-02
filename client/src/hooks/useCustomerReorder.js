import { useState } from 'react';
import { arrayMove } from '@dnd-kit/sortable';
import api from '../api/axios';
import { errorMessage } from '../utils/apiError';

const FETCH_PAGE_SIZE = 100;

/**
 * Reordering is a deliberate mode: the admin confirms to start, arranges the whole active list (nothing is sent),
 * then confirms to save. The page supplies its busy flag, notification and confirmation dialog.
 */
export const useCustomerReorder = ({ setSubmitting, setNotification, setConfirmation, onSaved }) => {
    const [reorderMode, setReorderMode] = useState(false);
    const [orderBackup, setOrderBackup] = useState([]); // the whole list as it was when reordering started
    const [reorderList, setReorderList] = useState([]); // the whole active list being arranged (every page, no filters)

    const orderChanged = reorderMode && reorderList.map(c => c.id).join() !== orderBackup.map(c => c.id).join();
    // Reads every page of the active list in the server's saved order, ignoring search / filters.
    const loadWholeList = async () => {
        const all = [];
        let pageNo = 1;
        let totalPages = 1;
        do {
            const res = await api.get('/api/customers', { params: { include_inactive: false, page: pageNo, limit: FETCH_PAGE_SIZE } });
            all.push(...res.data.customers);
            totalPages = res.data.pagination?.totalPages ?? 1;
            pageNo += 1;
        } while (pageNo <= totalPages);
        return all;
    };

    const beginReorder = async () => {
        setSubmitting(true);
        try {
            const all = await loadWholeList();
            setOrderBackup(all);
            setReorderList(all);
            setReorderMode(true);
        } catch (err) {
            setNotification({ type: 'error', message: errorMessage(err, 'Could not load all customers to reorder. Please try again.') });
        } finally {
            setSubmitting(false);
        }
    };

    const startReorder = () => {
        setConfirmation({
            isOpen: true,
            title: 'Reorder customers',
            message: 'You can now arrange all customers and the order everyone sees will change. Nothing is saved until you press "Save order" and confirm.',
            confirmText: 'Start reordering',
            action: beginReorder
        });
    };

    // While reordering a drag / move only rearranges the list on screen; nothing is sent to the server.
    const handleDragEnd = ({ active, over }) => {
        if (!reorderMode || !over || active.id === over.id) return;
        const from = reorderList.findIndex(c => c.id === active.id);
        const to = reorderList.findIndex(c => c.id === over.id);
        if (from === -1 || to === -1) return;
        setReorderList(arrayMove(reorderList, from, to));
    };

    const moveCustomer = (id, where) => {
        const from = reorderList.findIndex(c => c.id === id);
        if (from === -1) return;
        const to = where === 'top' ? 0 : where === 'up' ? from - 1 : from + 1;
        if (to < 0 || to >= reorderList.length) return;
        setReorderList(arrayMove(reorderList, from, to));
    };

    const cancelReorder = () => {
        setReorderList([]);
        setOrderBackup([]);
        setReorderMode(false);
        setNotification({ type: 'info', message: 'Reordering cancelled. The order was not changed.' });
    };

    const saveOrder = () => {
        if (!orderChanged) {
            setReorderMode(false);
            setNotification({ type: 'info', message: 'The order was not changed.' });
            return;
        }
        setConfirmation({
            isOpen: true,
            title: 'Save new order',
            message: 'Save this order? Everyone, including salespersons, will see customers in this order.',
            confirmText: 'Save order',
            action: async () => {
                setSubmitting(true);
                try {
                    await api.patch('/api/customers/reorder', { customerIds: reorderList.map(c => c.id) });
                    setReorderMode(false);
                    setReorderList([]);
                    setOrderBackup([]);
                    setNotification({ type: 'success', message: 'Customer order saved' });
                    onSaved();
                } catch (err) {
                    // Stay in reorder mode with the draft intact so it can be saved again.
                    setNotification({ type: 'error', message: errorMessage(err, 'Failed to save the new order. Please try again.') });
                } finally {
                    setSubmitting(false);
                }
            }
        });
    };

    return { active: reorderMode, list: reorderList, start: startReorder, cancel: cancelReorder, save: saveOrder, dragEnd: handleDragEnd, move: moveCustomer };
};
