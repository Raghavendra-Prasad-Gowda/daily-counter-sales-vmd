import { Save, Info } from 'lucide-react';
import InventoryForm from '../InventoryForm';

/** The admin's drag-and-drop editor for the counter's category and product order. */
const LayoutTab = ({ date, onSaved }) => (
    <div className="space-y-6">
        {/* Info Box - Sticky */}
        <div className="sticky top-[220px] z-10 bg-blue-50 border border-blue-200 rounded-lg p-4 flex items-start gap-3">
            <Info className="w-5 h-5 text-blue-600 flex-shrink-0 mt-0.5" />
            <div>
                <h4 className="text-sm font-semibold text-blue-900">Drag and Drop to Reorder</h4>
                <p className="text-sm text-blue-700 mt-1">
                    Use the grip handles (⋮⋮) to drag categories and products into your desired order.
                    Click <strong>"Save Layout"</strong> button when you're done to save changes.
                    All users will see the new order after you save.
                </p>
            </div>
        </div>

        {/* Layout Editor */}
        <div>
            <h3 className="text-lg font-semibold text-gray-900 mb-2">Daily Sales Counter Layout</h3>
            <p className="text-sm text-gray-600 mb-4">
                Customize the order by dragging and dropping, then click "Save Layout" to apply changes.
            </p>

            {/* Show the actual inventory table */}
            <InventoryForm
                date={date}
                lockStatus={{ is_locked: false }}
                enableDragDrop={true}
                hideSaveButton={true}
                showLayoutSaveButton={true}
                readOnly={true}
                onSaveLayout={onSaved}
            />
        </div>
    </div>
);

export default LayoutTab;
