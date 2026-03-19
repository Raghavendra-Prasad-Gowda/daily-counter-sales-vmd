const { calculateInventoryStats } = require('../utils/calculations');

describe('calculateInventoryStats', () => {
    const baseItem = {
        opening_stock: 10,
        stock_5am: 20,
        stock_12pm: 15,
        stock_3pm: 5,
        route_return: 2,
        night_stock: 8
    };

    test('totalFlow = opening + 5am + 12pm + 3pm + returns', () => {
        const { totalFlow } = calculateInventoryStats(baseItem, 50, 30);
        // 10 + 20 + 15 + 5 + 2 = 52
        expect(totalFlow).toBe(52);
    });

    test('soldQty = totalFlow - nightStock', () => {
        const { soldQty } = calculateInventoryStats(baseItem, 50, 30);
        // 52 - 8 = 44
        expect(soldQty).toBe(44);
    });

    test('totalSales = soldQty * sellingPrice', () => {
        const { totalSales } = calculateInventoryStats(baseItem, 50, 30);
        // 44 * 50 = 2200
        expect(totalSales).toBe(2200);
    });

    test('totalProfit = soldQty * (sellingPrice - purchasePrice)', () => {
        const { totalProfit } = calculateInventoryStats(baseItem, 50, 30);
        // 44 * (50 - 30) = 44 * 20 = 880
        expect(totalProfit).toBe(880);
    });

    test('zero sales when sellingPrice is 0', () => {
        const { totalSales, totalProfit } = calculateInventoryStats(baseItem, 0, 0);
        expect(totalSales).toBe(0);
        expect(totalProfit).toBe(0);
    });

    test('handles missing fields (treats as 0)', () => {
        const { totalFlow, soldQty } = calculateInventoryStats({}, 50, 30);
        expect(totalFlow).toBe(0);
        expect(soldQty).toBe(0);
    });

    test('handles string numeric values from DB', () => {
        const item = {
            opening_stock: '10',
            stock_5am: '20',
            stock_12pm: '0',
            stock_3pm: '0',
            route_return: '0',
            night_stock: '5'
        };
        const { soldQty } = calculateInventoryStats(item, 40, 30);
        // totalFlow = 10+20 = 30, sold = 30-5 = 25
        expect(soldQty).toBe(25);
    });

    test('soldQty can be negative (more night stock than total flow)', () => {
        const item = { ...baseItem, night_stock: 100 };
        const { soldQty } = calculateInventoryStats(item, 50, 30);
        expect(soldQty).toBeLessThan(0);
    });
});
