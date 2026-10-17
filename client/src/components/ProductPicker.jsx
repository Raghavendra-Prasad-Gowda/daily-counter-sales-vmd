import { useState } from 'react';
import { X } from 'lucide-react';

/**
 * Optional multi-select product search with a quantity per product.
 * `products` — [{ id, name, unit }]; `value` — array of `{ id, quantity }` where `quantity` is the text
 * typed ('' = none), in the product's own unit (packets, litres, ...).
 * Selected products show as rows with a quantity box and a remove button; the dropdown lists only the
 * products not yet chosen that match the search text.
 */
const ProductPicker = ({ products, value, onChange, label = 'Products (optional)' }) => {
    const [query, setQuery] = useState('');
    const [open, setOpen] = useState(false);

    const selected = value
        .map(item => ({ item, product: products.find(p => p.id === item.id) }))
        .filter(row => row.product);
    const chosen = new Set(value.map(item => item.id));
    const matches = products.filter(p =>
        !chosen.has(p.id) && p.name.toLowerCase().includes(query.trim().toLowerCase())
    );

    const add = (product) => {
        onChange([...value, { id: product.id, quantity: '' }]);
        setQuery('');
    };
    const remove = (id) => onChange(value.filter(v => v.id !== id));
    const setQuantity = (id, quantity) => onChange(value.map(v => (v.id === id ? { ...v, quantity } : v)));

    return (
        <div className="relative">
            <label className="block text-sm font-medium text-gray-700">{label}</label>
            {selected.length > 0 && (
                <ul className="mt-1 space-y-2">
                    {selected.map(({ item, product: p }) => (
                        <li key={p.id} className="flex items-center gap-2 pl-3 pr-1 py-1.5 rounded-lg bg-blue-50 border border-blue-100">
                            <span className="flex-1 min-w-0 text-sm font-medium text-blue-900 truncate">{p.name}</span>
                            <input
                                type="number" inputMode="decimal" min="0.001" step="any"
                                value={item.quantity}
                                placeholder="Qty"
                                aria-label={`Quantity of ${p.name}`}
                                onChange={e => setQuantity(p.id, e.target.value)}
                                className="w-20 border border-gray-300 rounded-md p-1.5 text-sm text-right bg-white"
                            />
                            <span className="w-14 text-xs text-gray-500 truncate">{p.unit || 'qty'}</span>
                            <button type="button" onClick={() => remove(p.id)} aria-label={`Remove ${p.name}`}
                                className="p-1 rounded-full text-blue-800 hover:bg-blue-200">
                                <X className="w-4 h-4" />
                            </button>
                        </li>
                    ))}
                </ul>
            )}
            <input
                type="text"
                value={query}
                placeholder="Search and add products"
                onChange={e => { setQuery(e.target.value); setOpen(true); }}
                onFocus={() => setOpen(true)}
                onBlur={() => setTimeout(() => setOpen(false), 150)}
                className="mt-1 block w-full border border-gray-300 rounded-md shadow-sm p-2"
            />
            {open && (
                <ul className="absolute z-10 mt-1 w-full max-h-48 overflow-y-auto bg-white border border-gray-200 rounded-md shadow-lg">
                    {matches.length === 0 ? (
                        <li className="px-3 py-2 text-sm text-gray-500">No matching products</li>
                    ) : matches.map(p => (
                        <li key={p.id}
                            onMouseDown={() => add(p)}
                            className="px-3 py-2 text-sm cursor-pointer hover:bg-blue-50">
                            {p.name}{p.unit ? <span className="text-gray-400"> · {p.unit}</span> : null}
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
};

export default ProductPicker;
