import { useState, useEffect } from 'react';
import ProductPicker from './ProductPicker';

/**
 * The part of the screen still visible. On iPad and iPhone the keyboard covers the page without resizing it, so a
 * full-height panel would put its amount box behind the keyboard.
 */
const useVisibleArea = () => {
    const read = () => {
        const v = window.visualViewport;
        return v ? { top: v.offsetTop, height: v.height } : null;
    };
    const [area, setArea] = useState(read);
    useEffect(() => {
        const v = window.visualViewport;
        if (!v) return undefined;
        const update = () => setArea(read());
        v.addEventListener('resize', update);
        v.addEventListener('scroll', update);
        return () => { v.removeEventListener('resize', update); v.removeEventListener('scroll', update); };
    }, []);
    return area;
};

/**
 * Items of one customer's bulk credit: products picked by brand (`ProductPicker`), with the amount and note at the
 * bottom, above the keyboard.
 * `products` — [{ id, name, unit, category? }]; `items` — [{ id, quantity }] with `quantity` the typed text ('' = none).
 */
const BulkItemsSheet = ({ customerName, products, items, note, amount, onItems, onNote, onAmount, onClose }) => {
    const area = useVisibleArea();

    useEffect(() => {
        const onKey = (e) => { if (e.key === 'Escape') onClose(); };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [onClose]);

    // The page behind must not scroll while the panel is open.
    useEffect(() => {
        const before = document.body.style.overflow;
        document.body.style.overflow = 'hidden';
        return () => { document.body.style.overflow = before; };
    }, []);

    return (
        <div className="fixed inset-0 z-50 bg-black/50">
            {/* Positioned from the visible area, which only the browser knows. */}
            <div className="absolute inset-x-0 top-0 h-full flex justify-center sm:p-4" style={area ? { top: area.top, height: area.height } : undefined}>
                <div role="dialog" aria-modal="true" aria-label={`Items for ${customerName}`}
                    className="bg-white w-full max-w-3xl h-full sm:rounded-2xl shadow-xl flex flex-col overflow-hidden">
                    <div className="flex items-center justify-between gap-3 px-3 sm:px-4 py-2 border-b border-gray-200">
                        <div className="min-w-0">
                            <h3 className="text-base sm:text-lg font-bold text-gray-900 truncate">{customerName}</h3>
                            <p className="text-xs text-gray-500">Items given on credit (optional)</p>
                        </div>
                        <button type="button" onClick={onClose} className="shrink-0 px-6 min-h-[44px] rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-700">Done</button>
                    </div>

                    <div className="flex-1 min-h-0 px-3 sm:px-4 py-2 bg-slate-50">
                        <ProductPicker products={products} value={items} onChange={onItems} label="Products" fill />
                    </div>

                    <div className="flex items-center gap-2 px-3 sm:px-4 py-2 border-t border-gray-200">
                        <input type="text" value={note} maxLength={2000} onChange={e => onNote(e.target.value)} aria-label="Note" placeholder="Note (optional)"
                            className="flex-1 min-w-0 min-h-[48px] border border-gray-300 rounded-lg px-3 text-base" />
                        <label className="flex items-center gap-2 shrink-0 font-semibold text-gray-800">
                            <span className="sr-only">Amount </span>₹
                            <input type="text" inputMode="decimal" value={amount} placeholder="Amount" onChange={e => onAmount(e.target.value)}
                                className="w-28 sm:w-40 min-h-[48px] border-2 border-blue-600 rounded-lg px-3 text-right text-lg font-bold" />
                        </label>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default BulkItemsSheet;
