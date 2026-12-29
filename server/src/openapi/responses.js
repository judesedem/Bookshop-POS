// Purpose: Zod schemas for every API response, used to generate docs/openapi.json.
// The test suite checks every response it receives against them (tests/helpers/contract.js),
// so a field added, removed or renamed in a service fails the tests until this file is updated.

import { z } from 'zod';

/** Registry of response components; each schema added here becomes components.schemas.<id>. */
export const responseRegistry = z.registry();

/**
 * Register a schema as a named OpenAPI component and return it.
 *
 * @template {z.ZodType} T
 * @param {string} id - Component name, e.g. "Product".
 * @param {T} schema - Zod schema.
 * @param {string} description - Shown in the generated document.
 * @returns {T} The same schema, so it can be used inside other schemas.
 */
function component(id, schema, description) {
  responseRegistry.add(schema, { id, description });
  return schema;
}

// ---------- Shared building blocks ----------

const id = () => z.uuid();
const timestamp = () => z.iso.datetime({ offset: false });
const nullableString = () => z.string().nullable();
/** Money is always integer pesewas (GH₵12.50 = 1250). */
const money = () => z.int().nonnegative();
/** Balances can go below zero only through data fixes, so they are plain integers. */
const signedMoney = () => z.int();
const count = () => z.int().nonnegative();

const PageMeta = component(
  'PageMeta',
  z.strictObject({
    page: z.int().positive(),
    limit: z.int().positive(),
    total: count(),
    total_pages: count(),
  }),
  'Pagination details sent with every list.',
);

/**
 * Wrap one record in the standard { data } envelope.
 *
 * @param {z.ZodType} schema - Record schema.
 * @returns {z.ZodObject} Envelope schema.
 */
function single(schema) {
  return z.strictObject({ data: schema });
}

/**
 * Wrap records in the standard paginated { data, meta } envelope.
 *
 * @param {z.ZodType} schema - Record schema.
 * @returns {z.ZodObject} Envelope schema.
 */
function page(schema) {
  return z.strictObject({ data: z.array(schema), meta: PageMeta });
}

// ---------- Errors ----------

export const ErrorDetail = component(
  'ErrorDetail',
  z.looseObject({
    field: z
      .string()
      .nullable()
      .describe(
        'Dotted path of the field, e.g. "lines.0.quantity"; null for the request as a whole.',
      ),
    location: z.enum(['body', 'query', 'params', 'headers']),
    code: z.string().describe('Machine-readable code, e.g. "REQUIRED", "NOT_FOUND", "INACTIVE".'),
    message: z.string().describe('Plain sentence that can be shown next to the field.'),
  }),
  'One problem with one field. Some codes add context fields such as "available" or "credit_limit".',
);

export const ErrorResponse = component(
  'ErrorResponse',
  z.strictObject({
    error: z.strictObject({
      code: z.string().describe('e.g. VALIDATION_ERROR, UNAUTHORIZED, NOT_FOUND, CONFLICT.'),
      message: z.string(),
      details: z.array(ErrorDetail).optional(),
    }),
  }),
  'The error envelope every failed request returns.',
);

// ---------- Auth and health ----------

const Health = component(
  'Health',
  z.strictObject({ status: z.literal('ok'), timestamp: timestamp() }),
  'Liveness check.',
);

const LoginResult = component(
  'LoginResult',
  z.strictObject({
    token: z.string().describe('JWT. Send it as "Authorization: Bearer <token>".'),
    expires_in: z.string().describe('How long the token lasts, e.g. "8h".'),
  }),
  'A new access token.',
);

const CurrentUser = component(
  'CurrentUser',
  z.strictObject({ username: z.string() }),
  'The logged-in shopkeeper.',
);

// ---------- Master data ----------

const Supplier = component(
  'Supplier',
  z.strictObject({
    supplier_id: id(),
    name: z.string(),
    phone: nullableString(),
    active: z.boolean(),
  }),
  'A supplier or publisher.',
);

const Customer = component(
  'Customer',
  z.strictObject({
    customer_id: id(),
    name: z.string(),
    phone: nullableString(),
    type: z.enum(['customer', 'bookseller']),
    credit_limit: money().nullable().describe('Pesewas; null means no limit.'),
    active: z.boolean(),
  }),
  'Anyone who buys, including other book sellers.',
);

const Level = component(
  'Level',
  z.strictObject({ level_id: id(), name: z.string(), active: z.boolean() }),
  'A class level, e.g. "JHS 1". Books need one.',
);

const Brand = component(
  'Brand',
  z.strictObject({ brand_id: id(), name: z.string(), active: z.boolean() }),
  'A stationery brand. Stationery needs one.',
);

const AttributeValue = component(
  'AttributeValue',
  z.strictObject({
    value_id: id(),
    attribute_id: id(),
    value: z.string(),
    active: z.boolean(),
  }),
  'One choice of an attribute, e.g. "thick".',
);

const Attribute = component(
  'Attribute',
  z.strictObject({
    attribute_id: id(),
    name: z.string(),
    active: z.boolean(),
    values: z.array(AttributeValue),
  }),
  'A pick list such as "cover", with its values.',
);

const ProductAttribute = component(
  'ProductAttribute',
  z.strictObject({
    attribute_id: id(),
    name: z.string(),
    value_id: id(),
    value: z.string(),
  }),
  'One attribute value linked to a product.',
);

const Product = component(
  'Product',
  z.strictObject({
    product_id: id(),
    barcode: nullableString(),
    type: z.enum(['book', 'stationery']),
    name: z.string(),
    level_id: id().nullable().describe('Books only.'),
    brand_id: id().nullable().describe('Stationery only.'),
    supplier_id: id(),
    selling_price: money(),
    latest_cost: money().describe('Unit cost from the most recent delivery; 0 until one arrives.'),
    quantity: count().describe(
      'Current stock. Changes only through deliveries, sales, returns and adjustments.',
    ),
    low_stock_level: count(),
    active: z.boolean(),
    level_name: nullableString(),
    brand_name: nullableString(),
    attributes: z.array(ProductAttribute),
  }),
  'A book or stationery item.',
);

// ---------- Stock in and supplier money ----------

const DeliveryLine = component(
  'DeliveryLine',
  z.strictObject({
    delivery_id: id(),
    product_id: id(),
    quantity: z.int().positive(),
    unit_cost: money(),
  }),
  'One product on a delivery.',
);

const Delivery = component(
  'Delivery',
  z.strictObject({
    delivery_id: id(),
    supplier_id: id(),
    delivered_at: timestamp(),
    idempotency_key: id(),
    lines: z.array(DeliveryLine),
    total: money(),
  }),
  'Stock received from a supplier.',
);

const SupplierPayment = component(
  'SupplierPayment',
  z.strictObject({
    payment_id: id(),
    supplier_id: id(),
    amount: money(),
    paid_at: timestamp(),
    note: nullableString(),
    idempotency_key: id(),
  }),
  'Money paid to a supplier.',
);

const SupplierReturn = component(
  'SupplierReturn',
  z.strictObject({
    return_id: id(),
    product_id: id(),
    quantity: z.int().positive(),
    unit_cost: money(),
    reason: nullableString(),
    returned_at: timestamp(),
    idempotency_key: id(),
    supplier_id: id(),
    total: money(),
  }),
  'Stock sent back to its supplier for credit.',
);

const SupplierBalance = component(
  'SupplierBalance',
  z.strictObject({
    supplier_id: id(),
    total_delivered: money(),
    total_paid: money(),
    total_returned: money(),
    balance_owed: signedMoney(),
  }),
  'What the shop owes one supplier.',
);

const SupplierBalanceListItem = component(
  'SupplierBalanceListItem',
  SupplierBalance.extend({ name: z.string(), phone: nullableString(), active: z.boolean() }),
  'A supplier balance with the supplier details a list needs.',
);

// ---------- Sales and customer money ----------

const CreditWarning = component(
  'CreditWarning',
  z.strictObject({
    field: z.literal('customer_id'),
    location: z.literal('body'),
    code: z.literal('CREDIT_LIMIT_EXCEEDED'),
    message: z.string(),
    credit_limit: money(),
    balance_before: signedMoney(),
    balance_owed: signedMoney(),
  }),
  'The sale takes the customer over their credit limit.',
);

const SaleLine = component(
  'SaleLine',
  z.strictObject({
    sale_id: id(),
    product_id: id(),
    product_name: z.string().describe('Name at the time of sale.'),
    quantity: z.int().positive(),
    unit_price: money().describe('Price at the time of sale.'),
    line_total: money(),
  }),
  'One product on a sale. The buying cost is never sent.',
);

const Sale = component(
  'Sale',
  z.strictObject({
    sale_id: id(),
    bill_no: z.string().describe('e.g. "B-000123".'),
    sold_at: timestamp(),
    customer_id: id().nullable().describe('null for a walk-in cash sale.'),
    amount_paid: money(),
    idempotency_key: id(),
    customer_name: nullableString(),
    lines: z.array(SaleLine),
    total: money(),
    balance_due: signedMoney(),
    voided: z.boolean(),
    voided_at: timestamp().nullable(),
  }),
  'A sale with its lines and totals.',
);

const SaleCreated = component(
  'SaleCreated',
  z.strictObject({ data: Sale, warnings: z.array(CreditWarning).optional() }),
  'A new sale. "warnings" is present only when the sale went over a credit limit with confirm_credit_limit.',
);

const SalePreview = component(
  'SalePreview',
  z.strictObject({
    lines: z.array(
      z.strictObject({
        product_id: id(),
        product_name: z.string(),
        quantity: z.int().positive(),
        unit_price: money(),
        line_total: money(),
        available: count().describe('Stock on hand now.'),
      }),
    ),
    total: money(),
    amount_paid: money(),
    balance_due: signedMoney(),
    customer: z
      .strictObject({
        customer_id: id(),
        name: z.string(),
        credit_limit: money().nullable(),
        balance_owed: signedMoney(),
        balance_after_sale: signedMoney(),
      })
      .nullable(),
    problems: z.array(ErrorDetail).describe('Anything that would make POST /sales fail.'),
    warnings: z.array(CreditWarning),
    needs_confirmation: z
      .boolean()
      .describe('true when POST /sales needs confirm_credit_limit: true.'),
    can_submit: z.boolean().describe('true when there are no problems.'),
  }),
  'What POST /sales would do with this cart. Nothing is saved.',
);

const Receipt = component(
  'Receipt',
  z.strictObject({
    shop: z.strictObject({ name: z.string(), address: nullableString(), phone: nullableString() }),
    sale_id: id(),
    bill_no: z.string(),
    sold_at: timestamp(),
    customer: z
      .strictObject({
        name: z.string(),
        phone: nullableString(),
        balance_owed: signedMoney().describe('Across all sales, as of now.'),
      })
      .nullable(),
    lines: z.array(
      z.strictObject({
        product_name: z.string(),
        quantity: z.int().positive(),
        unit_price: money(),
        line_total: money(),
      }),
    ),
    total: money(),
    amount_paid: money(),
    balance_due: signedMoney(),
    voided: z.boolean(),
    voided_at: timestamp().nullable(),
  }),
  'Everything a printed or shared receipt shows.',
);

const SaleVoid = component(
  'SaleVoid',
  z.strictObject({
    void_id: id(),
    sale_id: id(),
    reason: z.string(),
    voided_at: timestamp(),
    idempotency_key: id(),
    bill_no: z.string(),
    lines: z.array(
      z.strictObject({
        return_id: id(),
        product_id: id(),
        quantity: z.int().positive(),
        refund_total: money(),
        credit_applied: money(),
        cash_refunded: money(),
      }),
    ),
    refund_total: money(),
    credit_applied: money(),
    cash_refunded: money(),
  }),
  'A whole sale undone. Each line is a return of kind "void".',
);

const SaleReturn = component(
  'SaleReturn',
  z.strictObject({
    return_id: id(),
    sale_id: id(),
    product_id: id(),
    quantity: z.int().positive(),
    refund_total: money(),
    credit_applied: money().describe('Part of the refund that reduced what the customer owes.'),
    cash_refunded: money(),
    reason: z.string(),
    returned_at: timestamp(),
    kind: z
      .enum(['return', 'void'])
      .optional()
      .describe(
        '"void" lines come from POST /sales/{sale_id}/void. Older records have no kind and are returns.',
      ),
    void_id: id().optional().describe('Void lines only.'),
    idempotency_key: id().nullable().describe('null on void lines; the key belongs to the void.'),
  }),
  'Goods a customer brought back.',
);

const CustomerPayment = component(
  'CustomerPayment',
  z.strictObject({
    payment_id: id(),
    customer_id: id(),
    amount: money(),
    paid_at: timestamp(),
    note: nullableString(),
    idempotency_key: id(),
  }),
  'Money a customer paid towards what they owe.',
);

const CustomerBalance = component(
  'CustomerBalance',
  z.strictObject({
    customer_id: id(),
    total_credit_sales: money(),
    total_paid: money(),
    balance_owed: signedMoney(),
    credit_limit: money().nullable(),
    over_limit: z.boolean(),
  }),
  'What one customer owes.',
);

const CustomerBalanceListItem = component(
  'CustomerBalanceListItem',
  CustomerBalance.extend({ name: z.string(), phone: nullableString(), active: z.boolean() }),
  'A customer balance with the customer details a list needs.',
);

const StockAdjustment = component(
  'StockAdjustment',
  z.strictObject({
    adjustment_id: id(),
    product_id: id(),
    quantity: z.int().describe('Signed: negative removes stock.'),
    unit_cost: money().describe('The product latest_cost at the time.'),
    reason: z.enum(['damaged', 'lost', 'stocktake']),
    adjusted_at: timestamp(),
    idempotency_key: id(),
  }),
  'A stock correction for damage, loss or a stocktake.',
);

// ---------- Reports ----------

const SummaryTotals = z.strictObject({
  bills: count(),
  gross_sales: money(),
  returns_total: money(),
  voids_total: money(),
  net_sales: signedMoney(),
  cost_of_goods: signedMoney(),
  gross_profit: signedMoney(),
  cash_from_sales: money(),
  customer_payments_received: money(),
  cash_refunded: money(),
  net_cash_in: signedMoney(),
  supplier_payments_made: money(),
});

const SalesSummary = component(
  'SalesSummary',
  z.strictObject({
    from: z.iso.date(),
    to: z.iso.date(),
    group_by: z.enum(['day', 'month']),
    totals: SummaryTotals,
    buckets: z.array(
      SummaryTotals.extend({ period: z.string().describe('"2026-12-29" or "2026-12".') }),
    ),
  }),
  'Sales, profit and cash for a date range.',
);

const TopProduct = component(
  'TopProduct',
  z.strictObject({
    product_id: id(),
    name: z.string(),
    quantity_sold: signedMoney(),
    revenue: signedMoney(),
    cost: signedMoney(),
    profit: signedMoney(),
  }),
  'A best seller in the chosen range.',
);

const StockValue = component(
  'StockValue',
  z.strictObject({
    total_units: count(),
    total_stock_value: money(),
    product_count: count(),
  }),
  'Units on hand and their value at latest cost.',
);

const LowStockItem = component(
  'LowStockItem',
  z.strictObject({
    product_id: id(),
    name: z.string(),
    quantity: count(),
    low_stock_level: count(),
    supplier_id: id(),
  }),
  'A product at or below its low-stock level.',
);

const Debts = component(
  'Debts',
  z.strictObject({
    suppliers: z.strictObject({ total_owed: signedMoney(), count: count() }),
    customers: z.strictObject({ total_owed: signedMoney(), count: count() }),
  }),
  'What the shop owes suppliers and what customers owe the shop.',
);

const Dashboard = component(
  'Dashboard',
  z.strictObject({
    today: z.strictObject({
      date: z.iso.date(),
      bills: count(),
      net_sales: signedMoney(),
      gross_profit: signedMoney(),
      net_cash_in: signedMoney(),
    }),
    low_stock_count: count(),
    stock_value: z.strictObject({ total_units: count(), total_stock_value: money() }),
    debts: z.strictObject({
      suppliers_total_owed: signedMoney(),
      customers_total_owed: signedMoney(),
    }),
  }),
  'The figures on the home screen.',
);

// ---------- Response bodies, by name ----------

/**
 * Every response body the API sends, by component name. operations.js refers to these names.
 * Envelopes are registered too, so each operation's response is a single $ref.
 */
export const responseBodies = {
  ErrorResponse,
  HealthResponse: component('HealthResponse', single(Health), 'Health check.'),
  LoginResponse: component('LoginResponse', single(LoginResult), 'Login result.'),
  CurrentUserResponse: component('CurrentUserResponse', single(CurrentUser), 'Current user.'),
  SupplierResponse: component('SupplierResponse', single(Supplier), 'One supplier.'),
  SupplierPage: component('SupplierPage', page(Supplier), 'A page of suppliers.'),
  CustomerResponse: component('CustomerResponse', single(Customer), 'One customer.'),
  CustomerPage: component('CustomerPage', page(Customer), 'A page of customers.'),
  LevelResponse: component('LevelResponse', single(Level), 'One level.'),
  LevelPage: component('LevelPage', page(Level), 'A page of levels.'),
  BrandResponse: component('BrandResponse', single(Brand), 'One brand.'),
  BrandPage: component('BrandPage', page(Brand), 'A page of brands.'),
  AttributeResponse: component('AttributeResponse', single(Attribute), 'One attribute.'),
  AttributePage: component('AttributePage', page(Attribute), 'A page of attributes.'),
  AttributeValueResponse: component(
    'AttributeValueResponse',
    single(AttributeValue),
    'One attribute value.',
  ),
  ProductResponse: component('ProductResponse', single(Product), 'One product.'),
  ProductPage: component('ProductPage', page(Product), 'A page of products.'),
  DeliveryResponse: component('DeliveryResponse', single(Delivery), 'One delivery.'),
  DeliveryPage: component('DeliveryPage', page(Delivery), 'A page of deliveries.'),
  SupplierPaymentResponse: component(
    'SupplierPaymentResponse',
    single(SupplierPayment),
    'One supplier payment.',
  ),
  SupplierPaymentPage: component(
    'SupplierPaymentPage',
    page(SupplierPayment),
    'A page of supplier payments.',
  ),
  SupplierReturnResponse: component(
    'SupplierReturnResponse',
    single(SupplierReturn),
    'One supplier return.',
  ),
  SupplierReturnPage: component(
    'SupplierReturnPage',
    page(SupplierReturn),
    'A page of supplier returns.',
  ),
  SupplierBalanceResponse: component(
    'SupplierBalanceResponse',
    single(SupplierBalance),
    'One supplier balance.',
  ),
  SupplierBalancePage: component(
    'SupplierBalancePage',
    page(SupplierBalanceListItem),
    'A page of supplier balances.',
  ),
  SaleCreated,
  SaleResponse: component('SaleResponse', single(Sale), 'One sale.'),
  SalePage: component('SalePage', page(Sale), 'A page of sales.'),
  SalePreviewResponse: component('SalePreviewResponse', single(SalePreview), 'A sale preview.'),
  ReceiptResponse: component('ReceiptResponse', single(Receipt), 'A receipt.'),
  SaleVoidResponse: component('SaleVoidResponse', single(SaleVoid), 'A sale void.'),
  SaleReturnResponse: component('SaleReturnResponse', single(SaleReturn), 'One sale return.'),
  SaleReturnPage: component('SaleReturnPage', page(SaleReturn), 'A page of sale returns.'),
  CustomerPaymentResponse: component(
    'CustomerPaymentResponse',
    single(CustomerPayment),
    'One customer payment.',
  ),
  CustomerPaymentPage: component(
    'CustomerPaymentPage',
    page(CustomerPayment),
    'A page of customer payments.',
  ),
  CustomerBalanceResponse: component(
    'CustomerBalanceResponse',
    single(CustomerBalance),
    'One customer balance.',
  ),
  CustomerBalancePage: component(
    'CustomerBalancePage',
    page(CustomerBalanceListItem),
    'A page of customer balances.',
  ),
  StockAdjustmentResponse: component(
    'StockAdjustmentResponse',
    single(StockAdjustment),
    'One stock adjustment.',
  ),
  StockAdjustmentPage: component(
    'StockAdjustmentPage',
    page(StockAdjustment),
    'A page of stock adjustments.',
  ),
  SalesSummaryResponse: component('SalesSummaryResponse', single(SalesSummary), 'Sales summary.'),
  TopProductPage: component('TopProductPage', page(TopProduct), 'A page of top products.'),
  StockValueResponse: component('StockValueResponse', single(StockValue), 'Stock value.'),
  LowStockPage: component('LowStockPage', page(LowStockItem), 'A page of low-stock products.'),
  DebtsResponse: component('DebtsResponse', single(Debts), 'Debts.'),
  DashboardResponse: component('DashboardResponse', single(Dashboard), 'Dashboard figures.'),
};
