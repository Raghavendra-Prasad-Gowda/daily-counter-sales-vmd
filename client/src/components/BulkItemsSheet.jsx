import { useState, useEffect } from 'react';
import { X, Minus, Plus } from 'lucide-react';

const STEP_BUTTON = 'w-11 h-11 shrink-0 flex items-center justify-center rounded-lg border border-gray-300 bg-white text-gray-800 hover:bg-gray-50';

/** A quantity typed with at most 3 decimals (the server's limit). */
const cleanQuantity = (text) => text.replace(/[^0-9.]/g, '').replace(/^(\d*\.?\d{0,3}).*$/, '$1');

/**
 * Items of one customer's bulk credit: add products, set quantities, note and amount in a panel of their own, so a
 * long list never crowds the customer list.
 * `products` — [{ id, name, unit }]; `items` — [{ id, quantity }] with `quantity` the typed text ('' = none).
 */
const BulkItemsSheet = ({ customerName, products, items, note, amount, onItems, onNote, onAmount, onClose }) => {
    const [query, setQuery] = useState('');

    useEffect(() => {
        const onKey = (e) => { if (e.key === 'Escape') onClose(); };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [onClose]);

    const chosen = new Set(items.map(i => i.id));
    const matches = products.filter(p => !chosen.has(p.id) && p.name.toLowerCase().includes(query.trim().toLowerCase()));
    const lines = items.map(item => ({ ...item, product: products.find(p => p.id === item.id) })).filter(l => l.product);

    const setQuantity = (id, quantity) => onItems(items.map(i => (i.id === id ? { ...i, quantity } : i)));
    const step = (line, by) => setQuantity(line.id, String(Math.max(1, Number(((Number(line.quantity) || 0) + by).toFixed(3)))));

    return (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50">
            <div role="dialog" aria-modal="true" aria-label={`Items for ${customerName}`}
                className="bg-white w-full max-w-3xl h-[86%] rounded-t-2xl shadow-xl flex flex-col overflow-hidden">
                <div className="flex items-center justify-between gap-3 px-4 md:px-6 py-3 bg-blue-50 border-b border-blue-200">
                    <div className="min-w-0">
                        <h3 className="text-lg font-bold text-gray-900 truncate">{customerName}</h3>
                        <p className="text-sm text-gray-600">Items given on credit · {lines.length} {lines.length === 1 ? 'product' : 'products'}</p>
                    </div>
                    <button type="button" onClick={onClose} className="px-5 min-h-[44px] rounded-lg bg-blue-600 text-white font-semibold hover:bg-blue-700">Done</button>
                </div>

                <div className="px-4 md:px-6 py-3 border-b border-gray-200">
                    <input type="text" value={query} onChange={e => setQuery(e.target.value)} aria-label="Search products" placeholder="Search product"
                        className="w-full min-h-[44px] border border-gray-300 rounded-lg px-3 text-base" />
                    <div className="flex gap-2 overflow-x-auto mt-2 pb-1">
                        {matches.map(p => (
                            <button key={p.id} type="button" onClick={() => { onItems([...items, { id: p.id, quantity: '1' }]); setQuery(''); }}
                                className="shrink-0 min-h-[44px] px-3 rounded-lg border border-gray-300 text-sm font-semibold text-blue-700 whitespace-nowrap hover:bg-blue-50">
                                + {p.name}
                            </button>
                        ))}
                        {matches.length === 0 && <p className="text-sm text-gray-500 py-2">No matching products</p>}
                    </div>
                </div>

                <ul aria-label="Chosen products" className="flex-1 min-h-0 overflow-y-auto divide-y divide-gray-200">
                    {lines.length === 0 && <li className="p-6 text-center text-sm text-gray-500">Tap a product above to add it.</li>}
                    {lines.map(line => (
                        <li key={line.id} className="flex items-center gap-2 md:gap-3 px-4 md:px-6 py-2">
                            <div className="flex-1 min-w-0">
                                <p className="font-semibold text-gray-900 truncate">{line.product.name}</p>
                                <p className="text-xs text-gray-500">{line.product.unit || 'qty'}</p>
                            </div>
                            <button type="button" onClick={() => step(line, -1)} aria-label={`Less ${line.product.name}`} className={STEP_BUTTON}><Minus className="w-4 h-4" /></button>
                            <input type="text" inputMode="decimal" value={line.quantity} aria-label={`Quantity of ${line.product.name}`}
                                onChange={e => setQuantity(line.id, cleanQuantity(e.target.value))}
                                className="w-16 md:w-20 h-11 border border-gray-300 rounded-lg text-center text-lg font-bold" />
                            <button type="button" onClick={() => step(line, 1)} aria-label={`More ${line.product.name}`} className={STEP_BUTTON}><Plus className="w-4 h-4" /></button>
                            <button type="button" onClick={() => onItems(items.filter(i => i.id !== line.id))} aria-label={`Remove ${line.product.name}`}
                                className={`${STEP_BUTTON} !border-red-200 !text-red-700`}><X className="w-4 h-4" /></button>
                        </li>
                    ))}
                </ul>

                <div className="flex flex-wrap items-center gap-3 px-4 md:px-6 py-3 border-t border-gray-200 bg-gray-50">
                    <input type="text" value={note} maxLength={2000} onChange={e => onNote(e.target.value)} aria-label="Note" placeholder="Note (optional)"
                        className="flex-1 min-w-[12rem] min-h-[48px] border border-gray-300 rounded-lg px-3" />
                    <label className="flex items-center gap-2 font-semibold text-gray-800">
                        Amount ₹
                        <input type="text" inputMode="decimal" value={amount} placeholder="0" onChange={e => onAmount(e.target.value)}
                            className="w-32 min-h-[48px] border-2 border-blue-600 rounded-lg px-3 text-right text-lg font-bold" />
                    </label>
                </div>
            </div>
        </div>
    );
};

export default BulkItemsSheet;
