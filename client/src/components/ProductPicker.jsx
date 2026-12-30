import { useState, useRef } from 'react';
import { flushSync } from 'react-dom';
import { X, Minus, Plus, Search } from 'lucide-react';

const MAX_PRODUCTS = 50; // the server's limit per entry
const OTHER = 'Other'; // products with no category
const STEP = 'w-11 h-11 shrink-0 flex items-center justify-center rounded-lg border border-blue-300 bg-white text-blue-800 active:bg-blue-100';

/** A quantity typed with at most 3 decimals (the server's limit). */
const cleanQuantity = (text) => text.replace(/[^0-9.]/g, '').replace(/^(\d*\.?\d{0,3}).*$/, '$1');
const step = (quantity, by) => Number(((Number(quantity) || 0) + by).toFixed(3));
const groupOf = (product) => product.category?.name || OTHER;

/**
 * Optional products of a credit, picked by brand (the product's category): tap a brand, then + on a product and set
 * its quantity. Searching looks across every brand. "Added (N)" shows what has been chosen so far.
 * `products` — [{ id, name, unit, category? }] in display order; `value` — [{ id, quantity }] where `quantity` is the
 * typed text ('' = none), in the product's own unit. `fill` makes the list take the height its parent leaves it.
 */
const ProductPicker = ({ products, value, onChange, label = 'Products (optional)', fill = false }) => {
    const [query, setQuery] = useState('');
    const [brand, setBrand] = useState(null);
    const [showAdded, setShowAdded] = useState(false);
    const list = useRef(null);

    const items = new Map(value.map(item => [item.id, item]));
    const chosen = value.map(item => products.find(p => p.id === item.id)).filter(Boolean);
    const brands = [...new Set(products.map(groupOf))];
    const current = brands.includes(brand) ? brand : brands[0];
    const term = query.trim().toLowerCase();
    const viewingAdded = showAdded && chosen.length > 0 && !term;
    let shown = products.filter(p => (term ? p.name.toLowerCase().includes(term) : groupOf(p) === current));
    if (viewingAdded) shown = chosen;
    const full = value.length >= MAX_PRODUCTS;

    const add = (product) => {
        const items = [...value, { id: product.id, quantity: '1' }];
        if (!term) { onChange(items); return; }
        // Found by searching: show it under its brand with the quantity selected, ready to type over. Rendered at once
        // so the focus still belongs to the tap (iPad only opens the keyboard then).
        flushSync(() => { onChange(items); setBrand(groupOf(product)); setQuery(''); });
        const quantity = list.current.querySelector(`[data-product="${product.id}"] input`);
        quantity.focus();
        quantity.select();
    };
    const remove = (id) => onChange(value.filter(v => v.id !== id));
    const setQuantity = (id, quantity) => onChange(value.map(v => (v.id === id ? { ...v, quantity } : v)));
    // − below 1 takes the product off.
    const less = (item) => {
        const next = step(item.quantity, -1);
        if (next <= 0) remove(item.id);
        else setQuantity(item.id, String(next));
    };
    const browse = (name) => { setBrand(name); setQuery(''); setShowAdded(false); };

    return (
        <div className={`flex flex-col gap-2 min-w-0 ${fill ? 'h-full min-h-0' : ''}`}>
            <p className="text-sm font-medium text-gray-700">{label}</p>
            <div className="relative">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input type="text" value={query} aria-label="Search product to add" placeholder="Search all products"
                    onChange={e => setQuery(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); }} // must not submit the entry form
                    className="w-full min-h-[48px] border border-gray-300 rounded-lg pl-9 pr-3 text-base bg-white" />
            </div>
            {/* One row that swipes sideways, so any number of brands takes the same height. */}
            {brands.length > 1 && (
                <div role="group" aria-label="Brands" className="flex shrink-0 gap-2 overflow-x-auto pb-1">
                    {brands.map(name => {
                        const count = chosen.filter(p => groupOf(p) === name).length;
                        const on = !term && !viewingAdded && name === current;
                        return (
                            <button key={name} type="button" aria-pressed={on} onClick={() => browse(name)}
                                className={`shrink-0 min-h-[44px] px-4 rounded-full border-2 text-sm font-bold whitespace-nowrap ${on ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white border-gray-300 text-gray-700'}`}>
                                {name}
                                {count > 0 && <span className={`ml-2 px-2 rounded-full text-xs ${on ? 'bg-white text-blue-700' : 'bg-blue-600 text-white'}`}>{count}</span>}
                            </button>
                        );
                    })}
                </div>
            )}
            <ul ref={list} aria-label={viewingAdded ? 'Added products' : 'Products to add'}
                className={`overflow-y-auto overscroll-contain bg-white border border-gray-200 rounded-lg divide-y divide-gray-100 ${fill ? 'flex-1 min-h-0' : 'max-h-64'}`}>
                {shown.length === 0 && <li className="p-3 text-sm text-gray-500">No matching products</li>}
                {shown.map(p => {
                    const item = items.get(p.id);
                    return (
                        <li key={p.id} data-product={p.id} aria-label={p.name} className={`flex items-center gap-1 pl-3 pr-1 py-1.5 ${item ? 'bg-blue-50' : ''}`}>
                            <div className="flex-1 min-w-0">
                                <p className="text-sm font-semibold text-gray-900 break-words">{p.name}</p>
                                <p className="text-xs text-gray-500">{p.unit || 'qty'}</p>
                            </div>
                            {item ? (
                                <>
                                    <button type="button" onClick={() => less(item)} aria-label={`Less ${p.name}`} className={STEP}><Minus className="w-4 h-4" /></button>
                                    <input type="text" inputMode="decimal" value={item.quantity} aria-label={`Quantity of ${p.name}`}
                                        onChange={e => setQuantity(p.id, cleanQuantity(e.target.value))}
                                        className="w-14 h-11 shrink-0 border border-blue-300 rounded-lg bg-white text-center text-base font-bold" />
                                    <button type="button" onClick={() => setQuantity(p.id, String(step(item.quantity, 1)))} aria-label={`More ${p.name}`} className={STEP}><Plus className="w-4 h-4" /></button>
                                    <button type="button" onClick={() => remove(p.id)} aria-label={`Remove ${p.name}`}
                                        className="w-9 h-11 shrink-0 flex items-center justify-center rounded-lg text-red-700"><X className="w-4 h-4" /></button>
                                </>
                            ) : (
                                <button type="button" disabled={full} onClick={() => add(p)} aria-label={`Add ${p.name}`}
                                    className="w-11 h-11 shrink-0 flex items-center justify-center rounded-lg bg-blue-600 text-white disabled:bg-gray-200 disabled:text-gray-500">
                                    <Plus className="w-4 h-4" />
                                </button>
                            )}
                        </li>
                    );
                })}
            </ul>
            {full && <p className="text-xs font-medium text-gray-600">{MAX_PRODUCTS} products is the most one entry can hold.</p>}
            {chosen.length > 0 && (
                <button type="button" aria-pressed={viewingAdded} onClick={() => { setShowAdded(!viewingAdded); setQuery(''); }}
                    className="shrink-0 min-h-[44px] px-3 rounded-lg bg-indigo-50 border border-indigo-200 text-sm font-bold text-indigo-900 text-left">
                    Added ({chosen.length}) <span className="font-normal">— {viewingAdded ? 'back to products' : 'view and edit'}</span>
                </button>
            )}
        </div>
    );
};

export default ProductPicker;
