import { useState, useEffect, useRef } from 'react';
import { X, Minus, Plus, Search } from 'lucide-react';

const STEP = 'w-11 h-11 shrink-0 flex items-center justify-center rounded-lg border border-blue-300 bg-white text-blue-800 active:bg-blue-100';

/** A quantity typed with at most 3 decimals (the server's limit). */
const cleanQuantity = (text) => text.replace(/[^0-9.]/g, '').replace(/^(\d*\.?\d{0,3}).*$/, '$1');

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
 * Items of one customer's bulk credit, picked the way customers are: search, then tap to add. No product is listed
 * until something is typed; what has been added is listed below with its quantity. The amount and note stay at the
 * bottom, above the keyboard.
 * `products` — [{ id, name, unit }]; `items` — [{ id, quantity }] with `quantity` the typed text ('' = none).
 */
const BulkItemsSheet = ({ customerName, products, items, note, amount, onItems, onNote, onAmount, onClose }) => {
    const [query, setQuery] = useState('');
    const search = useRef(null);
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

    const byId = new Map(products.map(p => [p.id, p]));
    const added = new Set(items.map(i => i.id));
    const term = query.trim().toLowerCase();
    const found = term ? products.filter(p => !added.has(p.id) && p.name.toLowerCase().includes(term)) : [];

    // Ready for the next product: the box empties and keeps the keyboard.
    const add = (id) => {
        onItems([...items, { id, quantity: '1' }]);
        setQuery('');
        search.current?.focus();
    };
    const setQuantity = (id, quantity) => onItems(items.map(i => (i.id === id ? { ...i, quantity } : i)));
    const remove = (id) => onItems(items.filter(i => i.id !== id));
    // − below 1 takes the product off.
    const less = (item) => {
        const next = Number(((Number(item.quantity) || 0) - 1).toFixed(3));
        if (next <= 0) remove(item.id);
        else setQuantity(item.id, String(next));
    };
    const more = (item) => setQuantity(item.id, String(Number(((Number(item.quantity) || 0) + 1).toFixed(3))));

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

                    <div className="px-3 sm:px-4 py-2 border-b border-gray-200">
                        <div className="relative">
                            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                            <input type="text" ref={search} value={query} onChange={e => setQuery(e.target.value)} aria-label="Search product to add" placeholder="Search product to add"
                                className="w-full min-h-[48px] border-2 border-blue-600 rounded-lg pl-9 pr-3 text-base" />
                        </div>
                    </div>

                    <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-2 sm:p-3 space-y-3 bg-slate-50">
                        {term && (
                            <ul aria-label="Products to add" className="bg-white border border-gray-300 rounded-lg shadow-lg max-h-72 overflow-y-auto divide-y divide-gray-100">
                                {found.length === 0 && <li className="p-3 text-sm text-gray-500">No more products match.</li>}
                                {found.map(p => (
                                    <li key={p.id}>
                                        <button type="button" onClick={() => add(p.id)} aria-label={`Add ${p.name}`}
                                            className="w-full min-h-[52px] flex items-center justify-between gap-3 px-3 py-1 text-left hover:bg-blue-50">
                                            <span className="min-w-0">
                                                <span className="block font-semibold text-gray-900 break-words">{p.name}</span>
                                                <span className="block text-xs text-gray-500">{p.unit || 'qty'}</span>
                                            </span>
                                            <span className="text-sm font-bold text-blue-700 whitespace-nowrap">+ Add</span>
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        )}

                        <ul aria-label="Added products" className="bg-white rounded-xl border border-gray-200 shadow-sm divide-y divide-gray-200">
                            {items.length === 0 && <li className="p-8 text-center text-sm text-gray-500">Search above and tap a product to add it.</li>}
                            {items.map(item => {
                                const p = byId.get(item.id);
                                if (!p) return null;
                                return (
                                    <li key={p.id} aria-label={p.name} className="flex items-center gap-1 pl-3 pr-1 py-2">
                                        <div className="flex-1 min-w-0">
                                            <p className="text-sm font-semibold text-gray-900 break-words">{p.name}</p>
                                            <p className="text-xs text-gray-500">{p.unit || 'qty'}</p>
                                        </div>
                                        <button type="button" onClick={() => less(item)} aria-label={`Less ${p.name}`} className={STEP}><Minus className="w-4 h-4" /></button>
                                        <input type="text" inputMode="decimal" value={item.quantity} aria-label={`Quantity of ${p.name}`}
                                            onChange={e => setQuantity(p.id, cleanQuantity(e.target.value))}
                                            className="w-14 h-11 shrink-0 border border-blue-300 rounded-lg bg-white text-center text-base font-bold" />
                                        <button type="button" onClick={() => more(item)} aria-label={`More ${p.name}`} className={STEP}><Plus className="w-4 h-4" /></button>
                                        <button type="button" onClick={() => remove(p.id)} aria-label={`Remove ${p.name}`}
                                            className="w-9 h-11 shrink-0 flex items-center justify-center rounded-lg text-red-700"><X className="w-4 h-4" /></button>
                                    </li>
                                );
                            })}
                        </ul>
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
