import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DndContext } from '@dnd-kit/core';
import { SortableContext } from '@dnd-kit/sortable';
import { SortableCategoryHeader, SortableProductRow } from './SortableComponents';

const wrap = (ids, children) => (
    <DndContext>
        <SortableContext items={ids}>
            <table><tbody>{children}</tbody></table>
        </SortableContext>
    </DndContext>
);

const header = (props = {}) => (
    <SortableCategoryHeader
        category="Milk" categoryProducts={[{}, {}]} isCollapsed={false} onToggle={vi.fn()}
        completionPercentage={50} filledCount={1} totalCount={2} categoryTotalAmount={1234.5} categoryTotalProfit={200}
        isAggregated={false} sortableId="cat-Milk" {...props}
    />
);

describe('SortableCategoryHeader', () => {
    it('shows the name, item count, sales and progress', () => {
        render(wrap(['cat-Milk'], header()));
        expect(screen.getByText('Milk')).toBeInTheDocument();
        expect(screen.getByText('2 items')).toBeInTheDocument();
        expect(screen.getByText(/Sales: ₹1,234\.50/)).toBeInTheDocument();
        expect(screen.getByText('1/2 filled (50%)')).toBeInTheDocument();
        expect(document.getElementById('category-Milk')).toBeInTheDocument();
    });

    it('calls onToggle from the chevron button', async () => {
        const onToggle = vi.fn();
        render(wrap(['cat-Milk'], header({ onToggle })));
        await userEvent.click(screen.getByRole('button'));
        expect(onToggle).toHaveBeenCalled();
    });

    it.each([[0, 'bg-gray-300'], [20, 'bg-yellow-500'], [50, 'bg-blue-500'], [100, 'bg-green-500']])(
        'progress bar at %s%% uses %s', (pct, cls) => {
            render(wrap(['cat-Milk'], header({ completionPercentage: pct })));
            expect(document.querySelector('.rounded-full.h-full').className).toContain(cls);
        });

    it('aggregated mode shows profit instead of progress', () => {
        render(wrap(['cat-Milk'], header({ isAggregated: true })));
        expect(screen.getByText(/Profit: ₹200\.00/)).toBeInTheDocument();
        expect(screen.queryByText(/filled/)).not.toBeInTheDocument();
    });

    it('drag handle only with enableDragDrop; colSpan is configurable', () => {
        const { unmount } = render(wrap(['cat-Milk'], header()));
        expect(document.querySelector('.cursor-grab')).toBeNull();
        expect(document.querySelector('td').getAttribute('colspan')).toBe('11');
        unmount();
        render(wrap(['cat-Milk'], header({ enableDragDrop: true, colSpan: 9 })));
        expect(document.querySelector('.cursor-grab')).not.toBeNull();
        expect(document.querySelector('td').getAttribute('colspan')).toBe('9');
    });

    it('rounds the percentage', () => {
        render(wrap(['cat-Milk'], header({ completionPercentage: 33.333, filledCount: 1, totalCount: 3 })));
        expect(screen.getByText('1/3 filled (33%)')).toBeInTheDocument();
    });
});

describe('SortableProductRow', () => {
    const product = { id: 7, name: 'Toned Milk 500ml', type: 'Toned', unit: 'pkt' };
    const calc = () => ({ totalFlow: 15, soldQty: 12, totalCost: 600, sellingPrice: 50, totalProfit: 120 });
    const row = (props = {}) => (
        <SortableProductRow
            product={product} sortableId="prod-7" data={{ stock_received: '10', night_stock: '3', route_return: '', stock_3pm_received: '' }}
            openingStock={5} calculateRow={calc} handleInputChange={vi.fn()} isDisabled={false} isAggregated={false} {...props}
        />
    );

    it('shows the product type (falling back to the name) and unit', () => {
        const { unmount } = render(wrap(['prod-7'], row()));
        expect(screen.getByText('Toned')).toBeInTheDocument();
        expect(screen.getByText('pkt')).toBeInTheDocument();
        unmount();
        render(wrap(['prod-7'], row({ product: { ...product, type: null } })));
        expect(screen.getByText('Toned Milk 500ml')).toBeInTheDocument();
    });

    it('renders computed columns', () => {
        render(wrap(['prod-7'], row()));
        expect(screen.getByText('5.00')).toBeInTheDocument();
        expect(screen.getByText('15.00')).toBeInTheDocument();
        expect(screen.getByText('12.00')).toBeInTheDocument();
        expect(screen.getByText('50.00')).toBeInTheDocument();
        expect(screen.getByText('₹600.00')).toBeInTheDocument();
    });

    it('dashes unknown opening stock', () => {
        render(wrap(['prod-7'], row({ openingStock: null })));
        expect(screen.getByText('—')).toBeInTheDocument();
    });

    it('reports edits with the product id and field name', async () => {
        const handleInputChange = vi.fn();
        render(wrap(['prod-7'], row({ handleInputChange, data: { stock_received: '', night_stock: '' } })));
        const [received, night] = screen.getAllByRole('spinbutton');
        await userEvent.type(received, '4');
        await userEvent.type(night, '2');
        expect(handleInputChange).toHaveBeenCalledWith(7, 'stock_received', '4');
        expect(handleInputChange).toHaveBeenCalledWith(7, 'night_stock', '2');
    });

    it('midday adds 3PM and route-return inputs', async () => {
        const handleInputChange = vi.fn();
        render(wrap(['prod-7'], row({ hasRouteReturn: true, handleInputChange, data: { stock_received: '', night_stock: '', route_return: '', stock_3pm_received: '' } })));
        const inputs = screen.getAllByRole('spinbutton');
        expect(inputs).toHaveLength(4);
        await userEvent.type(inputs[1], '2');
        await userEvent.type(inputs[2], '1');
        expect(handleInputChange).toHaveBeenCalledWith(7, 'stock_3pm_received', '2');
        expect(handleInputChange).toHaveBeenCalledWith(7, 'route_return', '1');
    });

    it('disables inputs when locked', () => {
        render(wrap(['prod-7'], row({ isDisabled: true })));
        screen.getAllByRole('spinbutton').forEach((i) => expect(i).toBeDisabled());
    });

    it('flags negative input and negative sold quantity in red', () => {
        render(wrap(['prod-7'], row({
            data: { stock_received: '-1', night_stock: '-2' },
            calculateRow: () => ({ totalFlow: 1, soldQty: -3, totalCost: -150, sellingPrice: 50, totalProfit: -30 }),
        })));
        screen.getAllByRole('spinbutton').forEach((i) => expect(i.className).toMatch(/border-red-500/));
        expect(screen.getByText('-3.00').className).toMatch(/text-red-600/);
    });

    it('aggregated mode shows the four stock columns read-only plus profit', () => {
        render(wrap(['prod-7'], row({
            isAggregated: true,
            data: { stock_5am: 10, stock_12pm: '4', stock_3pm: undefined, route_return: 1 },
        })));
        expect(screen.queryAllByRole('spinbutton')).toHaveLength(1); // only night stock input remains (disabled by parent)
        expect(screen.getByText('10.00')).toBeInTheDocument();
        expect(screen.getByText('4.00')).toBeInTheDocument();
        expect(screen.getByText('—', { selector: 'td' })).toBeInTheDocument(); // missing stock_3pm
        expect(screen.getByText('₹120.00')).toBeInTheDocument();
    });
});
