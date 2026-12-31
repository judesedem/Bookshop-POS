// Purpose: Inventory (wireframes 01, 03, 04): stock overview, search and filters, the product
// table (cards on phones), and actions to add/edit products, adjust stock and receive deliveries.

import {
  AlertTriangle,
  BookOpen,
  Boxes,
  Landmark,
  PackagePlus,
  PenLine,
  Pencil,
  Plus,
  SlidersHorizontal,
  Truck,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { listAll, loadProducts } from '../api/shop.js';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  IconButton,
  PageHeader,
  Pagination,
  SearchInput,
  SkeletonRows,
  StatCard,
  StatusPill,
  Toggle,
  cx,
} from '../components/ui.jsx';
import { ProductDialog } from '../dialogs/ProductDialog.jsx';
import { AdjustStockDialog, DeliveryDialog } from '../dialogs/StockDialogs.jsx';
import { matchesProduct, money, num, productDetail } from '../lib/format.js';
import { useApi, useMediaQuery } from '../lib/hooks.js';

const PAGE_SIZE = 20;

export default function Inventory() {
  const [params, setParams] = useSearchParams();
  const isPhone = useMediaQuery('(max-width: 767px)');
  const products = useApi(() => loadProducts(), []);
  const levels = useApi(() => listAll('/levels'), []);
  const suppliers = useApi(() => listAll('/suppliers'), []);

  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [levelId, setLevelId] = useState('');
  const [supplierId, setSupplierId] = useState('');
  const [stock, setStock] = useState(params.get('stock') ?? '');
  const [showHidden, setShowHidden] = useState(false);
  const [page, setPage] = useState(1);
  const [dialog, setDialog] = useState(null); // { type: 'add' | 'edit' | 'adjust' | 'delivery', product? }
  const focusId = params.get('focus');

  // Deep link from the dashboard (?focus=id) highlights a product.
  useEffect(() => {
    if (!focusId || !products.data) return;
    const p = products.data.find((x) => x.product_id === focusId);
    if (p) setQuery(p.barcode || p.name);
  }, [focusId, products.data]);

  const all = useMemo(() => products.data ?? [], [products.data]);
  const filtered = useMemo(
    () =>
      all.filter(
        (p) =>
          (showHidden || p.active) &&
          (!category || p.type === category) &&
          (!levelId || p.level_id === levelId) &&
          (!supplierId || p.supplier_id === supplierId) &&
          (!stock ||
            (stock === 'attention' ? p.stock_status !== 'in_stock' : p.stock_status === stock)) &&
          matchesProduct(p, query),
      ),
    [all, showHidden, category, levelId, supplierId, stock, query],
  );

  useEffect(() => setPage(1), [query, category, levelId, supplierId, stock, showHidden]);

  const active = all.filter((p) => p.active);
  const stats = {
    titles: active.length,
    units: active.reduce((s, p) => s + p.quantity, 0),
    low: active.filter((p) => p.stock_status !== 'in_stock').length,
    publishers: new Set(active.map((p) => p.supplier_id)).size,
    value: active.reduce((s, p) => s + p.stock_value, 0),
  };

  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageItems = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const hasFilters = query || category || levelId || supplierId || stock || showHidden;

  function clearFilters() {
    setQuery('');
    setCategory('');
    setLevelId('');
    setSupplierId('');
    setStock('');
    setShowHidden(false);
    if (params.toString()) setParams({});
  }

  const onSaved = () => products.reload();

  return (
    <>
      <PageHeader
        title="Inventory"
        subtitle="Find, adjust and monitor available stock"
        actions={
          <>
            <Button
              variant="secondary"
              icon={Truck}
              onClick={() => setDialog({ type: 'delivery' })}
            >
              Receive stock
            </Button>
            <Button icon={Plus} onClick={() => setDialog({ type: 'add' })}>
              Add product
            </Button>
          </>
        }
      />

      <div className="stat-grid">
        <StatCard
          icon={BookOpen}
          label="Total titles"
          loading={!products.data}
          value={num(stats.titles)}
          hint="Books & stationery"
        />
        <StatCard
          icon={Boxes}
          label="Units available"
          loading={!products.data}
          value={num(stats.units)}
          hint={`Worth ${money(stats.value, { compact: true })} at cost`}
        />
        <StatCard
          icon={AlertTriangle}
          tone={stats.low > 0 ? 'warning' : undefined}
          label="Low stock"
          loading={!products.data}
          value={num(stats.low)}
          hint={
            <button type="button" className="link-btn" onClick={() => setStock('attention')}>
              Show items needing restock
            </button>
          }
        />
        <StatCard
          icon={Landmark}
          label="Publishers"
          loading={!products.data}
          value={num(stats.publishers)}
          hint="Consignment sources"
        />
      </div>

      <div className="filter-bar">
        <SearchInput
          value={query}
          onChange={setQuery}
          placeholder="Search products, class levels, publishers, barcode…"
          className="filter-search"
        />
        <select
          className="input select"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          aria-label="Category"
        >
          <option value="">All categories</option>
          <option value="book">Textbooks</option>
          <option value="stationery">Stationery</option>
        </select>
        <select
          className="input select"
          value={levelId}
          onChange={(e) => setLevelId(e.target.value)}
          aria-label="Class level"
        >
          <option value="">Class level</option>
          {(levels.data ?? []).map((l) => (
            <option key={l.level_id} value={l.level_id}>
              {l.name}
            </option>
          ))}
        </select>
        <select
          className="input select"
          value={supplierId}
          onChange={(e) => setSupplierId(e.target.value)}
          aria-label="Publisher"
        >
          <option value="">All publishers</option>
          {(suppliers.data ?? [])
            .slice()
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((s) => (
              <option key={s.supplier_id} value={s.supplier_id}>
                {s.name}
              </option>
            ))}
        </select>
        <select
          className="input select"
          value={stock}
          onChange={(e) => setStock(e.target.value)}
          aria-label="Stock status"
        >
          <option value="">Stock status</option>
          <option value="in_stock">Available</option>
          <option value="attention">Needs restock</option>
          <option value="low_stock">Low stock</option>
          <option value="out_of_stock">Out of stock</option>
        </select>
        <Toggle checked={showHidden} onChange={setShowHidden} label="Show hidden" />
      </div>

      <Card
        title="Product inventory"
        actions={
          hasFilters && (
            <button type="button" className="link-btn" onClick={clearFilters}>
              Clear filters
            </button>
          )
        }
      >
        {products.error && !products.data ? (
          <ErrorState error={products.error} onRetry={products.reload} />
        ) : !products.data ? (
          <SkeletonRows rows={8} />
        ) : filtered.length === 0 ? (
          <EmptyState
            title={all.length === 0 ? 'No products yet' : 'No matching products'}
            message={
              all.length === 0
                ? 'Add your first textbook or stationery item.'
                : 'Try a different title, class level or publisher.'
            }
            action={
              all.length === 0 ? (
                <Button icon={Plus} onClick={() => setDialog({ type: 'add' })}>
                  Add product
                </Button>
              ) : (
                <Button onClick={clearFilters}>Clear filters</Button>
              )
            }
          />
        ) : isPhone ? (
          <>
            <ul className="stock-cards">
              {pageItems.map((p) => (
                <li
                  key={p.product_id}
                  className={cx(
                    'stock-card',
                    !p.active && 'is-hidden',
                    p.product_id === focusId && 'is-focus',
                  )}
                >
                  <button
                    type="button"
                    className="stock-card-main"
                    onClick={() => setDialog({ type: 'edit', product: p })}
                  >
                    <span className="stock-card-name">{p.name}</span>
                    <span className="muted small">
                      {productDetail(p)} · {money(p.selling_price)}
                    </span>
                    <span className="muted small">{p.quantity} available</span>
                  </button>
                  <div className="stock-card-side">
                    <StatusPill
                      status={p.stock_status}
                      label={p.stock_status === 'in_stock' ? 'In stock' : undefined}
                    />
                    <IconButton
                      icon={SlidersHorizontal}
                      label={`Adjust stock for ${p.name}`}
                      onClick={() => setDialog({ type: 'adjust', product: p })}
                    />
                  </div>
                </li>
              ))}
            </ul>
            <Pagination
              page={page}
              pageCount={pageCount}
              onPage={setPage}
              total={filtered.length}
              pageSize={PAGE_SIZE}
            />
          </>
        ) : (
          <>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Product</th>
                    <th>Category</th>
                    <th>Level / brand</th>
                    <th className="hide-md">Publisher</th>
                    <th className="num">Price</th>
                    <th className="num">In stock</th>
                    <th>Status</th>
                    <th className="actions-col">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((p) => (
                    <tr
                      key={p.product_id}
                      className={cx(
                        !p.active && 'is-hidden',
                        p.product_id === focusId && 'is-focus',
                      )}
                    >
                      <td>
                        <div className="cell-product">
                          <span className="cell-icon" aria-hidden>
                            {p.type === 'book' ? <BookOpen size={16} /> : <PenLine size={16} />}
                          </span>
                          <span>
                            <span className="strong">{p.name}</span>
                            {(p.barcode || !p.active) && (
                              <span className="muted small block">
                                {!p.active && 'Hidden · '}
                                {p.barcode}
                              </span>
                            )}
                          </span>
                        </div>
                      </td>
                      <td>{p.type === 'book' ? 'Textbook' : 'Stationery'}</td>
                      <td>{productDetail(p)}</td>
                      <td className="hide-md">{p.supplier_name}</td>
                      <td className="num">{money(p.selling_price)}</td>
                      <td className="num strong">{p.quantity}</td>
                      <td>
                        <StatusPill status={p.stock_status} />
                      </td>
                      <td className="actions-col">
                        <div className="row-actions">
                          <IconButton
                            icon={Pencil}
                            label={`Edit ${p.name}`}
                            onClick={() => setDialog({ type: 'edit', product: p })}
                          />
                          <IconButton
                            icon={SlidersHorizontal}
                            label={`Adjust stock for ${p.name}`}
                            onClick={() => setDialog({ type: 'adjust', product: p })}
                          />
                          <IconButton
                            icon={PackagePlus}
                            label={`Receive delivery of ${p.name}`}
                            onClick={() => setDialog({ type: 'delivery', product: p })}
                          />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination
              page={page}
              pageCount={pageCount}
              onPage={setPage}
              total={filtered.length}
              pageSize={PAGE_SIZE}
            />
          </>
        )}
      </Card>

      <ProductDialog
        open={dialog?.type === 'add' || dialog?.type === 'edit'}
        product={dialog?.type === 'edit' ? dialog.product : null}
        onClose={() => setDialog(null)}
        onSaved={onSaved}
      />
      <AdjustStockDialog
        open={dialog?.type === 'adjust'}
        product={dialog?.type === 'adjust' ? dialog.product : null}
        onClose={() => setDialog(null)}
        onSaved={onSaved}
      />
      <DeliveryDialog
        open={dialog?.type === 'delivery'}
        productId={dialog?.type === 'delivery' ? dialog.product?.product_id : undefined}
        onClose={() => setDialog(null)}
        onSaved={() => {
          onSaved();
          suppliers.reload();
        }}
      />
    </>
  );
}
