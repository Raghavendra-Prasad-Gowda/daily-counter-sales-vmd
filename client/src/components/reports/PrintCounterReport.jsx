import React from 'react';
import { formatQty, formatAmount } from '../../utils/sheetFormat';
import { P } from './printStyles';

// ─── Print Counter Sales Table ────────────────────────────────────────────────
const PrintCounterReport = ({ data, grouped, dateLabel, isSingleDay }) => {
    if (!data || !grouped.length) return null;
    const cols = isSingleDay ? 7 : 6;
    return (
        <div className="print-only">
            <div style={P.wrap}>
                {/* Header */}
                <div style={P.hdr}>
                    <div>
                        <h1 style={P.title}>Counter Sales Report</h1>
                        <p style={P.sub}>{dateLabel}</p>
                    </div>
                    <div style={P.totals}>
                        <div><strong>Total Sales:</strong> {formatAmount(data.totalAmount)}</div>
                        <div><strong>Total Profit:</strong> {formatAmount(data.totalProfit)}</div>
                    </div>
                </div>

                {/* Table */}
                <table style={P.tbl}>
                    <thead>
                        <tr>
                            <th style={P.th()}>Product</th>
                            <th style={P.th()}>Stock Received</th>
                            <th style={P.th()}>Sold Qty</th>
                            {isSingleDay && <th style={P.th()}>Remaining</th>}
                            <th style={P.th()}>Price (₹)</th>
                            <th style={P.th()}>Sales (₹)</th>
                            <th style={P.th()}>Profit (₹)</th>
                        </tr>
                    </thead>
                    <tbody>
                        {grouped.map(cat => {
                            const catSales = cat.items.reduce((s, i) => s + (parseFloat(i.total_sales) || 0), 0);
                            const catProfit = cat.items.reduce((s, i) => s + (parseFloat(i.total_profit) || 0), 0);
                            return (
                                <React.Fragment key={cat.name}>
                                    <tr style={P.catRow}>
                                        <td colSpan={cols} style={P.catTd}>
                                            {cat.name} &nbsp;({cat.items.length} items)
                                            <span style={{ float: 'right', fontWeight: '600', fontSize: '10px' }}>
                                                Sales: {formatAmount(catSales)} &nbsp;|&nbsp; Profit: {formatAmount(catProfit)}
                                            </span>
                                        </td>
                                    </tr>
                                    {cat.items.map((item, idx) => (
                                        <tr key={idx} style={{ background: idx % 2 ? '#fafafa' : '#fff' }}>
                                            <td style={P.td()}>
                                                <strong>{item.productType || item.productName}</strong>
                                                {item.unit && <span style={{ color: '#666', fontSize: '9px' }}> ({item.unit})</span>}
                                            </td>
                                            <td style={P.td()}>{formatQty(item.total_flow)}</td>
                                            <td style={{ ...P.td(), fontWeight: '700' }}>{formatQty(item.sold_qty)}</td>
                                            {isSingleDay && <td style={P.td()}>{formatQty(item.night_stock)}</td>}
                                            <td style={P.td()}>{formatQty(item.price)}</td>
                                            <td style={{ ...P.td(), fontWeight: '700' }}>{formatAmount(item.total_sales)}</td>
                                            <td style={P.td()}>{formatAmount(item.total_profit)}</td>
                                        </tr>
                                    ))}
                                </React.Fragment>
                            );
                        })}
                    </tbody>
                    <tfoot>
                        <tr style={P.foot}>
                            <td colSpan={isSingleDay ? 5 : 4} style={P.footTd()}>GRAND TOTAL</td>
                            <td style={P.footTd()}>{formatAmount(data.totalAmount)}</td>
                            <td style={P.footTd()}>{formatAmount(data.totalProfit)}</td>
                        </tr>
                    </tfoot>
                </table>
            </div>
        </div>
    );
};

export default PrintCounterReport;
