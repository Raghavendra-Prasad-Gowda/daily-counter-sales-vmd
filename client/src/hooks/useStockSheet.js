import { useState, useEffect } from 'react';
import api from '../api/axios';
import { categoryOf } from '../utils/stockMath';

const EMPTY_ROW = { stock_received: '', stock_3pm_received: '', route_return: '', night_stock: '' };

/** Loads one date's stock sheet: products, rates, saved figures and the category order to show them in. */
export const useStockSheet = ({ date, userShift, onLoaded, onError }) => {
    const [products, setProducts] = useState([]);
    const [inventory, setInventory] = useState({});
    const [openingStocks, setOpeningStocks] = useState({});
    const [rates, setRates] = useState({});
    const [hasRouteReturn, setHasRouteReturn] = useState(false);
    const [isLastShift, setIsLastShift] = useState(false);
    const [loading, setLoading] = useState(true);
    const [storedIds, setStoredIds] = useState(new Set()); // products that already have a row in the database
    const [categoryOrder, setCategoryOrder] = useState([]);
    const [collapsedCategories, setCollapsedCategories] = useState({});

    useEffect(() => {
        // Only the newest load may fill the form: switching dates (or StrictMode's double run) leaves an older
        // request in flight, and if it answered last it would overwrite the new date's rates and stock.
        let stale = false;
        const fetchData = async () => {
            setLoading(true);
            try {
                const [productsRes, ratesRes, inventoryRes] = await Promise.all([
                    api.get('/api/products?active=true'),
                    api.get(`/api/rates?date=${date}`),
                    api.get(`/api/inventory/daily/${date}`)
                ]);
                if (stale) return;

                const productsData = productsRes.data;
                const ratesData = ratesRes.data;
                const inventoryData = inventoryRes.data;

                const existingProductIds = new Set(inventoryData.map(i => i.product_id));
                setStoredIds(existingProductIds);

                productsData.sort((a, b) => {
                    const catOrderA = a.category?.display_order ?? 999;
                    const catOrderB = b.category?.display_order ?? 999;
                    if (catOrderA !== catOrderB) return catOrderA - catOrderB;
                    return (a.display_order ?? 999) - (b.display_order ?? 999);
                });

                setProducts(productsData);

                const ratesMap = {};
                ratesData.forEach(r => ratesMap[r.product_id] = r);
                setRates(ratesMap);

                // Determine shift capabilities from API response
                if (inventoryData.length > 0) {
                    setHasRouteReturn(inventoryData[0].has_route_return ?? false);
                    setIsLastShift(inventoryData[0].is_last_shift ?? false);
                } else if (userShift) {
                    setHasRouteReturn(userShift.display_order > 1 && !(userShift.is_last_shift ?? false));
                    setIsLastShift(userShift.is_last_shift ?? false);
                }

                const initialInventory = {};
                const initialOpeningStocks = {};

                productsData.forEach(p => {
                    const existing = inventoryData.find(i => i.product_id === p.id);
                    if (existing) {
                        initialInventory[p.id] = {
                            stock_received: existing.stock_received ?? '',
                            stock_3pm_received: existing.stock_3pm_received ?? '',
                            route_return: existing.route_return ?? '',
                            night_stock: existing.night_stock ?? ''
                        };
                        if (existing.opening_stock !== null && existing.opening_stock !== undefined) {
                            initialOpeningStocks[p.id] = parseFloat(existing.opening_stock);
                        }
                    } else {
                        initialInventory[p.id] = { ...EMPTY_ROW };
                    }
                });
                setInventory(initialInventory);
                setOpeningStocks(initialOpeningStocks);
                onLoaded();
            } catch (err) {
                if (stale) return;
                console.error(err);
                onError('Failed to load data');
            } finally {
                if (!stale) setLoading(false);
            }
        };

        fetchData();
        return () => { stale = true; };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- reload only when the date changes, not on parent callback identity
    }, [date]);

    // Initialize category order
    useEffect(() => {
        if (products.length > 0) {
            const categoryMap = new Map();
            products.forEach(p => {
                const catName = categoryOf(p);
                if (!categoryMap.has(catName)) {
                    categoryMap.set(catName, p.category?.display_order ?? 999);
                }
            });

            const categories = Array.from(categoryMap.entries())
                .sort((a, b) => a[1] - b[1])
                .map(entry => entry[0]);

            const currentCats = [...categoryOrder].sort().join(',');
            const newCats = [...categories].sort().join(',');

            if (currentCats !== newCats || categoryOrder.length === 0) {
                setCategoryOrder(categories);
            }

            if (Object.keys(collapsedCategories).length === 0) {
                const initial = {};
                categories.forEach((cat, i) => { initial[cat] = i !== 0; });
                setCollapsedCategories(initial);
            }
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps -- seed order/collapse from products only; reading the current values must not re-run it
    }, [products]);

    return {
        products, setProducts, inventory, setInventory, openingStocks, rates, hasRouteReturn, isLastShift,
        loading, storedIds, categoryOrder, setCategoryOrder, collapsedCategories, setCollapsedCategories,
    };
};
