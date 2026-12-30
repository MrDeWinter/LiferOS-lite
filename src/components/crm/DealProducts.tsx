import React, { useEffect, useId, useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';
import type { Deal, DealProduct } from '../../types/crm';
import { lineAmount, productTotals } from '../../types/crm';
import { newId, saveDealProducts } from '../../lib/crm/store';
import { formatMoney } from '../../lib/crm/format';
import { useCrm } from './CrmContext';

/**
 * A deal's products (Frappe's products table): what is being sold, how many,
 * at what price and discount. The deal's value becomes the total. Saves when
 * you leave the table; products are remembered for the next deal.
 */
export const DealProducts: React.FC<{ deal: Deal }> = ({ deal }) => {
  const { personId, people, space, canEdit } = useCrm();
  const listId = useId();
  const tableRef = useRef<HTMLDivElement>(null);
  const [lines, setLines] = useState<DealProduct[]>(deal.products ?? []);
  const [dirty, setDirty] = useState(false);
  const currency = deal.value?.currency ?? space.currency;
  const catalog = (space.products ?? []).filter((p) => p.currency === currency);

  // Someone else (or another tab) changed the products: show theirs unless we're mid-edit.
  useEffect(() => {
    if (!dirty) setLines(deal.products ?? []);
  }, [deal.products, dirty]);

  const save = (next = lines) => {
    saveDealProducts(personId, deal.id, next, people);
    setDirty(false);
  };
  const update = (id: string, patch: Partial<DealProduct>) => {
    setDirty(true);
    setLines((list) =>
      list.map((line) => {
        if (line.id !== id) return line;
        const next = { ...line, ...patch };
        // Picking a known product fills in its price.
        if (patch.name !== undefined && !line.unitPrice) {
          const known = catalog.find((p) => p.name.toLowerCase() === patch.name!.trim().toLowerCase());
          if (known) next.unitPrice = known.unitPrice;
        }
        return next;
      }),
    );
  };
  const add = () => {
    setDirty(true);
    setLines((list) => [...list, { id: newId('line'), name: '', quantity: 1, unitPrice: 0, discountPercent: 0 }]);
    setTimeout(() => tableRef.current?.querySelector<HTMLInputElement>('tbody tr:last-child input')?.focus(), 0);
  };
  const remove = (id: string) => {
    const next = lines.filter((l) => l.id !== id);
    setLines(next);
    save(next);
  };

  const totals = productTotals(lines.filter((l) => l.name.trim()));
  const money = (amount: number) => formatMoney({ amount, currency });
  const num = (value: string) => {
    const n = Number(value);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  };

  if (!canEdit) {
    return (
      <div className="crm-products">
        {lines.length === 0 ? (
          <p className="crm-empty-inline">No products on this deal.</p>
        ) : (
          <>
            <table className="crm-table crm-products__table">
              <thead>
                <tr>
                  <th>Product or service</th>
                  <th data-numeric="">Qty</th>
                  <th data-numeric="">Unit price</th>
                  <th data-numeric="">Discount</th>
                  <th data-numeric="">Amount</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((line) => (
                  <tr key={line.id}>
                    <td>{line.name}</td>
                    <td data-numeric="">{line.quantity}</td>
                    <td data-numeric="">{money(line.unitPrice)}</td>
                    <td data-numeric="">{line.discountPercent ? `${line.discountPercent}%` : '—'}</td>
                    <td data-numeric="" className="crm-cell__number">{money(lineAmount(line))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="crm-products__foot">
              <span />
              <dl className="crm-products__totals">
                <div data-total="">
                  <dt>Total · the deal’s value</dt>
                  <dd>{money(totals.total)}</dd>
                </div>
              </dl>
            </div>
          </>
        )}
      </div>
    );
  }

  return (
    <div
      className="crm-products"
      ref={tableRef}
      onBlur={(e) => {
        if (dirty && !e.currentTarget.contains(e.relatedTarget as Node)) save();
      }}
    >
      {lines.length === 0 ? (
        <div className="crm-empty-inline">
          <p style={{ margin: '0 0 0.75rem' }}>No products on this deal yet. Add what you’re selling and the deal’s value becomes the total.</p>
          <button type="button" className="btn-modern-secondary" onClick={add}>
            <Plus size={13} /> Add product
          </button>
        </div>
      ) : (
        <>
          <table className="crm-table crm-products__table">
            <thead>
              <tr>
                <th>Product or service</th>
                <th data-numeric="">Qty</th>
                <th data-numeric="">Unit price</th>
                <th data-numeric="">Discount</th>
                <th data-numeric="">Amount</th>
                <th aria-label="Remove" />
              </tr>
            </thead>
            <tbody>
              {lines.map((line) => (
                <tr key={line.id}>
                  <td>
                    <input className="crm-input" list={listId} value={line.name} onChange={(e) => update(line.id, { name: e.target.value })} placeholder="e.g. Discovery sprint" aria-label="Product or service" />
                  </td>
                  <td data-numeric="">
                    <input className="crm-input crm-products__num" type="number" min="0" step="any" value={line.quantity} onChange={(e) => update(line.id, { quantity: num(e.target.value) })} aria-label="Quantity" />
                  </td>
                  <td data-numeric="">
                    <input className="crm-input crm-products__num" type="number" min="0" step="any" value={line.unitPrice} onChange={(e) => update(line.id, { unitPrice: num(e.target.value) })} aria-label={`Unit price in ${currency}`} />
                  </td>
                  <td data-numeric="">
                    <span className="crm-products__pct">
                      <input className="crm-input crm-products__num" type="number" min="0" max="100" step="any" value={line.discountPercent} onChange={(e) => update(line.id, { discountPercent: Math.min(100, num(e.target.value)) })} aria-label="Discount percent" />%
                    </span>
                  </td>
                  <td data-numeric="" className="crm-cell__number">{money(lineAmount(line))}</td>
                  <td>
                    <button type="button" className="crm-icon-btn" onClick={() => remove(line.id)} aria-label={`Remove ${line.name || 'this line'}`}>
                      <X size={13} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <datalist id={listId}>
            {catalog.map((p) => (
              <option key={p.id} value={p.name}>
                {money(p.unitPrice)}
              </option>
            ))}
          </datalist>
          <div className="crm-products__foot">
            <button type="button" className="btn-modern-ghost" onClick={add}>
              <Plus size={13} /> Add product
            </button>
            <dl className="crm-products__totals">
              <div>
                <dt>Subtotal</dt>
                <dd>{money(totals.subtotal)}</dd>
              </div>
              {totals.discount > 0 && (
                <div>
                  <dt>Discount</dt>
                  <dd>−{money(totals.discount)}</dd>
                </div>
              )}
              <div data-total="">
                <dt>Total · the deal’s value</dt>
                <dd>{money(totals.total)}</dd>
              </div>
            </dl>
          </div>
          {dirty && <p className="t-footnote" style={{ margin: 0 }}>Saves when you leave the table.</p>}
        </>
      )}
    </div>
  );
};
