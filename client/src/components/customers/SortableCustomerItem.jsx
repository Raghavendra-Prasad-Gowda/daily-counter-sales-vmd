import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { GripVertical, ChevronUp, ChevronDown, ChevronsUp } from 'lucide-react';

// One list row. Only while the admin is in reorder mode does it show a grip handle (drag) and move buttons
// (up / down / to top — the reliable way on a phone or for a long list); the row itself still opens the
// customer the rest of the time.
const SortableCustomerItem = ({ customer, reorder, position, total, onMove, children }) => {
    const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: customer.id, disabled: !reorder });
    const style = { transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.5 : 1 };
    const moveBtn = 'p-1.5 rounded border border-gray-300 text-gray-600 hover:bg-gray-100 disabled:opacity-30 disabled:hover:bg-transparent';
    if (!reorder) {
        return <li ref={setNodeRef} style={style} className="flex items-stretch bg-white"><div className="min-w-0 flex-1">{children}</div></li>;
    }
    // Reorder mode: a plain row per customer — grip handle, name / mobile / balance, then "No. N" and the move buttons on the right.
    return (
        <li ref={setNodeRef} style={style} className={`flex items-stretch bg-white ${isDragging ? 'ring-2 ring-blue-500 relative z-10' : ''}`}>
            <button
                type="button"
                {...attributes}
                {...listeners}
                aria-label={`Reorder ${customer.name}`}
                title="Drag to reorder"
                className="shrink-0 px-2 flex items-center cursor-grab active:cursor-grabbing text-gray-400 hover:text-gray-600 hover:bg-gray-100"
                style={{ touchAction: 'none' }}
            >
                <GripVertical className="w-5 h-5" />
            </button>
            <div className="min-w-0 flex-1">{children}</div>
            <div className="shrink-0 flex items-center gap-1 pr-2">
                <span className="text-xs font-bold text-gray-600 w-12 text-right pr-1">No. {position}</span>
                <button type="button" className={moveBtn} disabled={position === 1} onClick={() => onMove(customer.id, 'top')} aria-label={`Move ${customer.name} to top`} title="Move to top"><ChevronsUp className="w-5 h-5" /></button>
                <button type="button" className={moveBtn} disabled={position === 1} onClick={() => onMove(customer.id, 'up')} aria-label={`Move ${customer.name} up`} title="Move up"><ChevronUp className="w-5 h-5" /></button>
                <button type="button" className={moveBtn} disabled={position === total} onClick={() => onMove(customer.id, 'down')} aria-label={`Move ${customer.name} down`} title="Move down"><ChevronDown className="w-5 h-5" /></button>
            </div>
        </li>
    );
};

export default SortableCustomerItem;
