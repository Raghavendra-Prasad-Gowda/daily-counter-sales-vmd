import React from 'react';
import { formatQty, formatAmount } from '../../utils/sheetFormat';
import { P } from './printStyles';

// ─── Print Salesperson Table ──────────────────────────────────────────────────
const PrintSalespersonReport = ({ sp, grouped, dateLabel, username }) => {
    if (!sp || !grouped.length) return null;
    return (
        <div className="print-only">
            <div style={P.wrap}>
                {/* Header */}
                <div style={P.hdr}>
                    <div>
                        <h1 style={P.title}>Salesperson Report — {username}</h1>
                        <p style={P.sub}>{dateLabel}</p>
                    </div>
                    <div style={P.totals}>
                        <div><strong>Total Sales:</strong> {formatAmount(sp.totalSales)}</div>
                        <div><strong>Total Profit:</strong> {formatAmount(sp.totalProfit)}</div>
                    </div>
                </div>

                {/* Table */}
                <table style={P.tbl}>
                    <thead>
                        <tr>
                            <th style={P.th()}>Product</th>
                            <th style={P.th()}>Sold Qty</th>
                            <th style={P.th()}>Price (₹)</th>
                            <th style={P.th()}>Sales (₹)</th>
                            <th style={P.th()}>Profit (₹)</th>
                        </tr>
                    </thead>
                    <tbody>
                        {grouped.map(cat => {
                            const catSales = cat.products.reduce((s, p) => s + (parseFloat(p.total_sales) || 0), 0);
                            const catProfit = cat.products.reduce((s, p) => s + (parseFloat(p.total_profit) || 0), 0);
                            return (
                                <React.Fragment key={cat.name}>
                                    <tr style={P.catRow}>
                                        <td colSpan={5} style={P.catTd}>
                                            {cat.name} &nbsp;({cat.products.length} items)
                                            <span style={{ float: 'right', fontWeight: '600', fontSize: '10px' }}>
                                                Sales: {formatAmount(catSales)} &nbsp;|&nbsp; Profit: {formatAmount(catProfit)}
                                            </span>
                                        </td>
                                    </tr>
                                    {cat.products.map((p, idx) => (
                                        <tr key={idx} style={{ background: idx % 2 ? '#fafafa' : '#fff' }}>
                                            <td style={P.td()}>
                                                <strong>{p.productName}</strong>
                                                {p.unit && <span style={{ color: '#666', fontSize: '9px' }}> ({p.unit})</span>}
                                            </td>
                                            <td style={{ ...P.td(), fontWeight: '700' }}>{formatQty(p.sold_qty)}</td>
                                            <td style={P.td()}>{formatQty(p.price)}</td>
                                            <td style={{ ...P.td(), fontWeight: '700' }}>{formatAmount(p.total_sales)}</td>
                                            <td style={P.td()}>{formatAmount(p.total_profit)}</td>
                                        </tr>
                                    ))}
                                </React.Fragment>
                            );
                        })}
                    </tbody>
                    <tfoot>
                        <tr style={P.foot}>
                            <td colSpan={3} style={P.footTd()}>GRAND TOTAL</td>
                            <td style={P.footTd()}>{formatAmount(sp.totalSales)}</td>
                            <td style={P.footTd()}>{formatAmount(sp.totalProfit)}</td>
                        </tr>
                    </tfoot>
                </table>
            </div>
        </div>
    );
};

export default PrintSalespersonReport;
