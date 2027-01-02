import { useState } from 'react';
import { arrayMove } from '@dnd-kit/sortable';
import api from '../api/axios';
import { categoryOf } from '../utils/stockMath';

/** The admin's drag-to-arrange: reorders categories and products on screen, then saves both for everyone. */
export const useLayoutEditor = ({ products, setProducts, categoryOrder, setCategoryOrder, onSaved, onError, onDone }) => {
    const [savingLayout, setSavingLayout] = useState(false);

    const handleDragEnd = (event) => {
        const { active, over } = event;
        if (!over || active.id === over.id) return;
        const aStr = String(active.id);
        const oStr = String(over.id);
        if (aStr.startsWith('cat-') && oStr.startsWith('cat-')) {
            const oi = categoryOrder.indexOf(aStr.replace('cat-', ''));
            const ni = categoryOrder.indexOf(oStr.replace('cat-', ''));
            if (oi !== -1 && ni !== -1) setCategoryOrder(arrayMove(categoryOrder, oi, ni));
        } else if (aStr.startsWith('prod-') && oStr.startsWith('prod-')) {
            const apid = parseInt(aStr.replace('prod-', ''));
            const opid = parseInt(oStr.replace('prod-', ''));
            const ap = products.find(p => p.id === apid);
            const op = products.find(p => p.id === opid);
            if (categoryOf(ap || {}) === categoryOf(op || {})) {
                setProducts(prev => {
                    const cat = categoryOf(ap || {});
                    const catPs = prev.filter(p => categoryOf(p) === cat);
                    const others = prev.filter(p => categoryOf(p) !== cat);
                    return [...others, ...arrayMove(catPs, catPs.findIndex(p => p.id === apid), catPs.findIndex(p => p.id === opid))];
                });
            }
        }
    };

    const saveLayoutOrder = async () => {
        setSavingLayout(true);
        try {
            const categoryOrderData = categoryOrder.map((catName, index) => {
                const product = products.find(p => p.category?.name === catName);
                const catId = product?.category?.id;
                return catId ? { id: catId, display_order: index } : null;
            }).filter(Boolean);

            const productOrderData = [];
            categoryOrder.forEach(catName => {
                products.filter(p => categoryOf(p) === catName)
                    .forEach((product, index) => { productOrderData.push({ id: product.id, display_order: index }); });
            });

            await Promise.all([
                api.patch('/api/categories/reorder', { categoryOrders: categoryOrderData }),
                api.patch('/api/products/reorder', { productOrders: productOrderData })
            ]);
            if (onSaved) onSaved();
            return { success: true };
        } catch {
            onError('Failed to save layout order');
            setTimeout(() => onError(''), 3000);
            return { success: false };
        } finally {
            setSavingLayout(false);
            onDone();
        }
    };

    return { savingLayout, handleDragEnd, saveLayoutOrder };
};
