// Purpose: Seed sample textbooks and stationery (including low-stock items) in pesewas.

import { generateId } from '../../src/utils/id.js';

const SAMPLE_PRODUCTS = (draft) => {
  const supplierId = draft.supplier?.[0]?.supplier_id ?? null;
  const primary1Id = draft.level?.find((l) => l.name === 'Primary 1')?.level_id ?? null;
  const brandId = draft.brand?.[0]?.brand_id ?? null;

  return [
    {
      name: 'Primary 1 Mathematics Textbook',
      kind: 'textbook',
      supplier_id: supplierId,
      brand_id: null,
      level_id: primary1Id,
      selling_price: 4500,
      latest_cost: 3200,
      quantity: 2,
      low_stock_level: 5,
      active: true,
    },
    {
      name: 'Exercise Book 80 Leaves',
      kind: 'stationery',
      supplier_id: supplierId,
      brand_id: brandId,
      level_id: null,
      selling_price: 1200,
      latest_cost: 800,
      quantity: 25,
      low_stock_level: 10,
      active: true,
    },
  ];
};

export async function seedProducts(store) {
  const added = [];
  const skipped = [];
  let missingSupplier = false;

 await store.transaction((draft) => {
  draft.product = Array.isArray(draft.product) ? draft.product : [];

  // Why: Products reference supplier_id; on a fresh DB no supplier exists yet,
  // so create one seed supplier before building the product samples.
  draft.supplier = Array.isArray(draft.supplier) ? draft.supplier : [];
  if (draft.supplier.length === 0) {
    draft.supplier.push({
      supplier_id: generateId(),
      name: 'Seed Supplier',
      active: true,
    });
  }

  const samples = SAMPLE_PRODUCTS(draft);
  
    if (!samples.length || !samples[0].supplier_id) {
      missingSupplier = true;
      return;
    }

    for (const sample of samples) {
      if (draft.product.some((p) => p.name.toLowerCase() === sample.name.toLowerCase())) {
        skipped.push(sample.name);
      } else {
        draft.product.push({ product_id: generateId(), ...sample });
        added.push(sample.name);
      }
    }
  });

  if (missingSupplier) {
    console.warn('Skipping products: no supplier found. Seed suppliers before products.');
  }

  return { resource: 'products', added, skipped };
}