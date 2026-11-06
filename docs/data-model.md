
Bookshop POS Data Model (Final, v2)
Storage: JSON file for now. Each table is one collection, each _id field is a key, and → marks a foreign key. Money is stored as integer pesewas (GH₵12.50 = 1250). Dates are ISO strings. Records are never deleted or edited to correct history; corrections are new records.
Tables
supplier
Column
Notes
supplier_id
PK
name

active
false hides it, never delete
created_at

level
Column
Notes
level_id
PK
name
e.g. "Primary 1", "JHS 1"
brand
Column
Notes
brand_id
PK
name
e.g. "Vistaline", "JFK"
product
Column
Notes
product_id
PK
barcode
optional, unique when present (ISBN for books, EAN/UPC for stationery)
type
"book" or "stationery"
name
title or item name
level_id
→ level, books only
brand_id
→ brand, stationery only
size
stationery only, optional
supplier_id
→ supplier
selling_price
current price per unit, pesewas
quantity
cached total stock, never below 0
low_stock_level
flag when quantity is at or below this
active
false hides it from checkout, never delete
created_at

The cost price is not stored on the product. With FIFO it lives on each delivery batch.
delivery
Column
Notes
delivery_id
PK
supplier_id
→ supplier
delivered_at
date
created_at

delivery_item (a cost batch)
Column
Notes
delivery_id
→ delivery (PK part 1)
product_id
→ product (PK part 2)
quantity
amount delivered
unit_cost
cost per unit for this batch, pesewas
quantity_remaining
units of this batch still in stock
sale
Column
Notes
sale_id
PK, also the receipt number
sold_at
datetime
sale_item
One row per batch used. A sale that spans two batches of the same product gets two rows.
Column
Notes
sale_id
→ sale (PK part 1)
product_id
(PK part 2)
delivery_id
(PK part 3)
quantity

unit_price
price per unit at the time of sale, pesewas
(delivery_id, product_id) → delivery_item. The cost comes from that batch, so it is not copied here.
sale_return (customer refund)
Column
Notes
return_id
PK
sale_id, product_id, delivery_id
→ sale_item (the line being returned)
quantity

reason

returned_at
datetime
The refund amount is quantity × that line's unit_price. Stock goes back to the same batch.
supplier_return
Column
Notes
return_id
PK
delivery_id, product_id
→ delivery_item (the batch being returned)
quantity

reason

returned_at
date
The supplier comes from the product, and the cost from the batch.
supplier_payment
Column
Notes
payment_id
PK
supplier_id
→ supplier
amount
pesewas
paid_at
date
note
optional
stock_adjustment (damage, loss, stocktake fixes)
Column
Notes
adjustment_id
PK
delivery_id, product_id
→ delivery_item (the batch affected)
quantity
signed: negative removes stock, positive adds
reason
"damaged", "lost", "stocktake"
adjusted_at
date
Relationships
supplier 1 ── * product
supplier 1 ── * delivery 1 ── * delivery_item * ── 1 product
supplier 1 ── * supplier_payment
sale 1 ── * sale_item * ── 1 delivery_item
sale_item 1 ── * sale_return
delivery_item 1 ── * supplier_return
delivery_item 1 ── * stock_adjustment
level 1 ── * product
brand 1 ── * product
Calculated values (not stored)
• Sale total = Σ quantity × unit_price over its items
• Net sale total = sale total − refunds (sale_return quantity × unit_price)
• Sale profit = Σ quantity × (unit_price − batch unit_cost), minus the same for returned lines
• Supplier debt = Σ delivery quantity × unit_cost − Σ supplier_payment amount − Σ supplier_return quantity × batch unit_cost
• Stock value = Σ quantity_remaining × unit_cost
• Write-off loss = Σ negative adjustments × batch unit_cost
• Low stock = products where quantity <= low_stock_level
Accepted exceptions (stored but derivable)
• product.quantity = Σ quantity_remaining of that product's batches.
• delivery_item.quantity_remaining = quantity − sold + customer-returned − supplier-returned ± adjustments.
Both are updated in the same write as the sale, return, delivery or adjustment that changes them.
FIFO rule
A sale takes stock from the oldest batch (earliest delivered_at) with quantity_remaining > 0 and moves on to the next batch when one runs out. Each batch used becomes one sale_item row.
Implementation rules
1. Write the JSON file atomically: write to a temp file, then rename.
2. One sale, return or delivery is one write that updates every affected collection.
3. Validate foreign keys and "quantity never below 0" in code before saving.
4. Keep all reads and writes behind one data-layer interface so moving to SQLite or Postgres later is easy.
5. Never delete records. Use active = false, or add a reversing record.
Later (not in this version)
• Book swaps with other shops
• User logins and roles
• Discounts
• Fetching book details from Open Library or Google Books when adding a product
