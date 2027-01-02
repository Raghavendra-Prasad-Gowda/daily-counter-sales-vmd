// ─── Print-only styles (inline — fully isolated from Tailwind) ────────────────
export const P = {
    wrap: { fontFamily: 'Arial, Helvetica, sans-serif', fontSize: '11px', color: '#000', lineHeight: '1.4' },
    hdr: { borderBottom: '2px solid #000', paddingBottom: '7px', marginBottom: '10px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' },
    title: { fontSize: '15px', fontWeight: '700', margin: '0 0 3px 0' },
    sub: { fontSize: '10px', color: '#444', margin: '0' },
    totals: { textAlign: 'right', fontSize: '11px' },
    tbl: { width: '100%', borderCollapse: 'collapse', fontSize: '10px' },
    th: () => ({ padding: '4px 7px', textAlign: 'center', fontWeight: '700', fontSize: '9px', textTransform: 'uppercase', letterSpacing: '0.04em', background: '#e8e8e8', border: '1px solid #aaa' }),
    td: () => ({ padding: '3px 7px', textAlign: 'center', border: '1px solid #ccc', verticalAlign: 'middle' }),
    catRow: { background: '#f0f0f0', borderTop: '2px solid #555', borderBottom: '1px solid #999' },
    catTd: { padding: '4px 8px', fontWeight: '700', fontSize: '10px', border: '1px solid #aaa', borderLeft: '3px solid #333' },
    foot: { background: '#e8e8e8', borderTop: '2px solid #333', fontWeight: '700' },
    footTd: () => ({ padding: '4px 8px', border: '1px solid #aaa', fontWeight: '700', textAlign: 'center' }),
};
