import { useState } from 'react';
import { X } from 'lucide-react';

/**
 * Optional multi-select product search.
 * `products` — [{ id, name, unit }]; `value` — array of selected product ids.
 * Selected products show as removable chips; the dropdown lists only the
 * products not yet chosen that match the search text.
 */
const ProductPicker = ({ products, value, onChange, label = 'Products (optional)' }) => {
    const [query, setQuery] = useState('');
    const [open, setOpen] = useState(false);

    const selected = value.map(id => products.find(p => p.id === id)).filter(Boolean);
    const matches = products.filter(p =>
        !value.includes(p.id) && p.name.toLowerCase().includes(query.trim().toLowerCase())
    );

    const add = (product) => {
        onChange([...value, product.id]);
        setQuery('');
    };
    const remove = (id) => onChange(value.filter(v => v !== id));

    return (
        <div className="relative">
            <label className="block text-sm font-medium text-gray-700">{label}</label>
            {selected.length > 0 && (
                <div className="mt-1 flex flex-wrap gap-2">
                    {selected.map(p => (
                        <span key={p.id} className="inline-flex items-center gap-1 pl-3 pr-1 py-1 text-sm font-medium rounded-full bg-blue-100 text-blue-800">
                            {p.name}
                            <button type="button" onClick={() => remove(p.id)} aria-label={`Remove ${p.name}`}
                                className="p-0.5 rounded-full hover:bg-blue-200">
                                <X className="w-3.5 h-3.5" />
                            </button>
                        </span>
                    ))}
                </div>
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
