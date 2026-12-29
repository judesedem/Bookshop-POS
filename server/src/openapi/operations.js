// Purpose: List every API operation for docs/openapi.json, reusing the Zod schemas the routes validate with.
// tests/openapi.test.js fails when a route in src/routes/ is missing here (or listed here but not served),
// and the contract check fails when a response does not match what is listed here.

import * as attribute from '../schemas/attribute.schema.js';
import { loginSchema } from '../schemas/auth.schema.js';
import * as brand from '../schemas/brand.schema.js';
import * as customerBalance from '../schemas/customerBalance.schema.js';
import * as customerPayment from '../schemas/customerPayment.schema.js';
import * as customer from '../schemas/customer.schema.js';
import * as delivery from '../schemas/delivery.schema.js';
import { idempotencyHeaderSchema } from '../schemas/idempotency.schema.js';
import * as level from '../schemas/level.schema.js';
import * as product from '../schemas/product.schema.js';
import * as report from '../schemas/report.schema.js';
import * as saleReturn from '../schemas/saleReturn.schema.js';
import * as sale from '../schemas/sale.schema.js';
import * as stockAdjustment from '../schemas/stockAdjustment.schema.js';
import * as supplierBalance from '../schemas/supplierBalance.schema.js';
import * as supplierPayment from '../schemas/supplierPayment.schema.js';
import * as supplierReturn from '../schemas/supplierReturn.schema.js';
import * as supplier from '../schemas/supplier.schema.js';

/**
 * @typedef {{
 *   method: 'get' | 'post' | 'patch',
 *   path: string,
 *   operationId: string,
 *   tag: string,
 *   summary: string,
 *   description?: string,
 *   public?: boolean,
 *   request?: {
 *     params?: import('zod').ZodType,
 *     query?: import('zod').ZodType,
 *     headers?: import('zod').ZodType,
 *     body?: import('zod').ZodType,
 *     bodyName?: string,
 *     bodyOptional?: boolean,
 *   },
 *   responses: Record<number, { body: string, description: string }>,
 *   errors: number[],
 * }} Operation
 */

// Why: Each money and stock write takes an Idempotency-Key. A retry with the same key and body
// returns the first result with 200; the same key with a different body returns 422.
const REPLAY =
  'Replay: this Idempotency-Key was already used with the same body. The first result is returned and nothing new is written.';

/**
 * Describe a create endpoint for master data (no Idempotency-Key).
 *
 * @param {object} options - Operation fields.
 * @returns {Operation} Operation.
 */
function createMaster({ path, operationId, tag, summary, body, bodyName, response, description }) {
  return {
    method: 'post',
    path,
    operationId,
    tag,
    summary,
    description,
    request: { body, bodyName },
    responses: { 201: { body: response, description: 'Created.' } },
    errors: [400, 409],
  };
}

/**
 * Describe a money or stock write that requires an Idempotency-Key.
 *
 * @param {object} options - Operation fields.
 * @returns {Operation} Operation.
 */
function createMoney({ path, operationId, tag, summary, body, bodyName, response, description }) {
  return {
    method: 'post',
    path,
    operationId,
    tag,
    summary,
    description,
    request: { headers: idempotencyHeaderSchema, body, bodyName },
    responses: {
      201: { body: response, description: 'Created.' },
      200: { body: response, description: REPLAY },
    },
    errors: [400, 404, 409, 422],
  };
}

/**
 * Describe a paginated list endpoint.
 *
 * @param {object} options - Operation fields.
 * @returns {Operation} Operation.
 */
function list({ path, operationId, tag, summary, query, response, description }) {
  return {
    method: 'get',
    path,
    operationId,
    tag,
    summary,
    description,
    request: { query },
    responses: { 200: { body: response, description: 'A page of results.' } },
    errors: [400],
  };
}

/**
 * Describe a get-one endpoint.
 *
 * @param {object} options - Operation fields.
 * @returns {Operation} Operation.
 */
function getOne({ path, operationId, tag, summary, params, response, description }) {
  return {
    method: 'get',
    path,
    operationId,
    tag,
    summary,
    description,
    request: { params },
    responses: { 200: { body: response, description: 'Found.' } },
    errors: [400, 404],
  };
}

/**
 * Describe a partial update of master data.
 *
 * @param {object} options - Operation fields.
 * @returns {Operation} Operation.
 */
function update({
  path,
  operationId,
  tag,
  summary,
  params,
  body,
  bodyName,
  response,
  description,
}) {
  return {
    method: 'patch',
    path,
    operationId,
    tag,
    summary,
    description,
    request: { params, body, bodyName },
    responses: { 200: { body: response, description: 'Updated.' } },
    errors: [400, 404, 409],
  };
}

/**
 * Describe the standard four master-data endpoints for one resource.
 *
 * @param {object} options - Resource fields.
 * @returns {Operation[]} Create, list, get and update.
 */
function masterResource({ path, name, plural, tag, schemas, response, page, notes = {} }) {
  const Name = name[0].toUpperCase() + name.slice(1);
  const Plural = plural[0].toUpperCase() + plural.slice(1);
  return [
    createMaster({
      path,
      operationId: `create${Name}`,
      tag,
      summary: `Create a ${name}`,
      description: notes.create,
      body: schemas.create,
      bodyName: `Create${Name}Request`,
      response,
    }),
    list({
      path,
      operationId: `list${Plural}`,
      tag,
      summary: `List ${plural}`,
      description: notes.list,
      query: schemas.list,
      response: page,
    }),
    getOne({
      path: `${path}/{id}`,
      operationId: `get${Name}`,
      tag,
      summary: `Get a ${name}`,
      params: schemas.id,
      response,
    }),
    update({
      path: `${path}/{id}`,
      operationId: `update${Name}`,
      tag,
      summary: `Update a ${name}`,
      description:
        notes.update ?? 'Send only the fields to change. Set active to false to hide it.',
      params: schemas.id,
      body: schemas.update,
      bodyName: `Update${Name}Request`,
      response,
    }),
  ];
}

/** @type {Operation[]} */
export const operations = [
  // ---------- System and auth ----------
  {
    method: 'get',
    path: '/health',
    operationId: 'getHealth',
    tag: 'System',
    summary: 'Check the server is up',
    public: true,
    responses: { 200: { body: 'HealthResponse', description: 'The server is running.' } },
    errors: [],
  },
  {
    method: 'post',
    path: '/auth/login',
    operationId: 'login',
    tag: 'Auth',
    summary: 'Log in and get an access token',
    description:
      'Send the token as "Authorization: Bearer <token>" on every other request. Limited to a few attempts per minute per IP.',
    public: true,
    request: { body: loginSchema, bodyName: 'LoginRequest' },
    responses: { 200: { body: 'LoginResponse', description: 'Logged in.' } },
    errors: [400, 401],
  },
  {
    method: 'get',
    path: '/auth/me',
    operationId: 'getCurrentUser',
    tag: 'Auth',
    summary: 'Get the logged-in user',
    responses: { 200: { body: 'CurrentUserResponse', description: 'The token is valid.' } },
    errors: [],
  },

  // ---------- Master data ----------
  ...masterResource({
    path: '/suppliers',
    name: 'supplier',
    plural: 'suppliers',
    tag: 'Suppliers',
    schemas: {
      create: supplier.createSupplierSchema,
      list: supplier.listSuppliersQuerySchema,
      id: supplier.supplierIdParamSchema,
      update: supplier.updateSupplierSchema,
    },
    response: 'SupplierResponse',
    page: 'SupplierPage',
  }),
  ...masterResource({
    path: '/customers',
    name: 'customer',
    plural: 'customers',
    tag: 'Customers',
    schemas: {
      create: customer.createCustomerSchema,
      list: customer.listCustomersQuerySchema,
      id: customer.customerIdParamSchema,
      update: customer.updateCustomerSchema,
    },
    response: 'CustomerResponse',
    page: 'CustomerPage',
  }),
  ...masterResource({
    path: '/levels',
    name: 'level',
    plural: 'levels',
    tag: 'Catalogue',
    schemas: {
      create: level.createLevelSchema,
      list: level.listLevelsQuerySchema,
      id: level.levelIdParamSchema,
      update: level.updateLevelSchema,
    },
    response: 'LevelResponse',
    page: 'LevelPage',
  }),
  ...masterResource({
    path: '/brands',
    name: 'brand',
    plural: 'brands',
    tag: 'Catalogue',
    schemas: {
      create: brand.createBrandSchema,
      list: brand.listBrandsQuerySchema,
      id: brand.brandIdParamSchema,
      update: brand.updateBrandSchema,
    },
    response: 'BrandResponse',
    page: 'BrandPage',
  }),
  ...masterResource({
    path: '/attributes',
    name: 'attribute',
    plural: 'attributes',
    tag: 'Catalogue',
    schemas: {
      create: attribute.createAttributeSchema,
      list: attribute.listAttributesQuerySchema,
      id: attribute.attributeIdParamSchema,
      update: attribute.updateAttributeSchema,
    },
    response: 'AttributeResponse',
    page: 'AttributePage',
    notes: { list: 'Each attribute comes with its values.' },
  }),
  {
    method: 'post',
    path: '/attributes/{id}/values',
    operationId: 'createAttributeValue',
    tag: 'Catalogue',
    summary: 'Add a value to an attribute',
    request: {
      params: attribute.attributeIdParamSchema,
      body: attribute.createAttributeValueSchema,
      bodyName: 'CreateAttributeValueRequest',
    },
    responses: { 201: { body: 'AttributeValueResponse', description: 'Created.' } },
    errors: [400, 404, 409],
  },
  update({
    path: '/attributes/{id}/values/{value_id}',
    operationId: 'updateAttributeValue',
    tag: 'Catalogue',
    summary: 'Update an attribute value',
    params: attribute.attributeValueParamSchema,
    body: attribute.updateAttributeValueSchema,
    bodyName: 'UpdateAttributeValueRequest',
    response: 'AttributeValueResponse',
  }),
  ...masterResource({
    path: '/products',
    name: 'product',
    plural: 'products',
    tag: 'Catalogue',
    schemas: {
      create: product.createProductSchema,
      list: product.listProductsQuerySchema,
      id: product.productIdParamSchema,
      update: product.updateProductSchema,
    },
    response: 'ProductResponse',
    page: 'ProductPage',
    notes: {
      create:
        'A book needs level_id; stationery needs brand_id. Stock and cost start at 0: they change only through deliveries, sales, returns and adjustments.',
      update: 'Send only the fields to change. type and supplier_id cannot change.',
    },
  }),
  {
    ...getOne({
      path: '/products/by-barcode/{barcode}',
      operationId: 'getProductByBarcode',
      tag: 'Catalogue',
      summary: 'Find a product by barcode',
      description: 'For barcode scanners at the till.',
      params: product.productBarcodeParamSchema,
      response: 'ProductResponse',
    }),
  },

  // ---------- Stock in and supplier money ----------
  createMoney({
    path: '/deliveries',
    operationId: 'createDelivery',
    tag: 'Stock',
    summary: 'Record a delivery from a supplier',
    description:
      'Adds stock and sets each product latest_cost to the delivered unit_cost, in one write.',
    body: delivery.createDeliverySchema,
    bodyName: 'CreateDeliveryRequest',
    response: 'DeliveryResponse',
  }),
  list({
    path: '/deliveries',
    operationId: 'listDeliveries',
    tag: 'Stock',
    summary: 'List deliveries',
    query: delivery.listDeliveriesQuerySchema,
    response: 'DeliveryPage',
  }),
  getOne({
    path: '/deliveries/{delivery_id}',
    operationId: 'getDelivery',
    tag: 'Stock',
    summary: 'Get a delivery',
    params: delivery.deliveryIdParamSchema,
    response: 'DeliveryResponse',
  }),
  createMoney({
    path: '/stock-adjustments',
    operationId: 'createStockAdjustment',
    tag: 'Stock',
    summary: 'Correct stock for damage, loss or a stocktake',
    body: stockAdjustment.createStockAdjustmentSchema,
    bodyName: 'CreateStockAdjustmentRequest',
    response: 'StockAdjustmentResponse',
  }),
  list({
    path: '/stock-adjustments',
    operationId: 'listStockAdjustments',
    tag: 'Stock',
    summary: 'List stock adjustments',
    query: stockAdjustment.listStockAdjustmentsQuerySchema,
    response: 'StockAdjustmentPage',
  }),
  getOne({
    path: '/stock-adjustments/{adjustment_id}',
    operationId: 'getStockAdjustment',
    tag: 'Stock',
    summary: 'Get a stock adjustment',
    params: stockAdjustment.stockAdjustmentIdParamSchema,
    response: 'StockAdjustmentResponse',
  }),
  createMoney({
    path: '/supplier-payments',
    operationId: 'createSupplierPayment',
    tag: 'Supplier money',
    summary: 'Record a payment to a supplier',
    body: supplierPayment.createSupplierPaymentSchema,
    bodyName: 'CreateSupplierPaymentRequest',
    response: 'SupplierPaymentResponse',
  }),
  list({
    path: '/supplier-payments',
    operationId: 'listSupplierPayments',
    tag: 'Supplier money',
    summary: 'List supplier payments',
    query: supplierPayment.listSupplierPaymentsQuerySchema,
    response: 'SupplierPaymentPage',
  }),
  getOne({
    path: '/supplier-payments/{payment_id}',
    operationId: 'getSupplierPayment',
    tag: 'Supplier money',
    summary: 'Get a supplier payment',
    params: supplierPayment.supplierPaymentIdParamSchema,
    response: 'SupplierPaymentResponse',
  }),
  createMoney({
    path: '/supplier-returns',
    operationId: 'createSupplierReturn',
    tag: 'Supplier money',
    summary: 'Send stock back to its supplier',
    body: supplierReturn.createSupplierReturnSchema,
    bodyName: 'CreateSupplierReturnRequest',
    response: 'SupplierReturnResponse',
  }),
  list({
    path: '/supplier-returns',
    operationId: 'listSupplierReturns',
    tag: 'Supplier money',
    summary: 'List supplier returns',
    query: supplierReturn.listSupplierReturnsQuerySchema,
    response: 'SupplierReturnPage',
  }),
  getOne({
    path: '/supplier-returns/{return_id}',
    operationId: 'getSupplierReturn',
    tag: 'Supplier money',
    summary: 'Get a supplier return',
    params: supplierReturn.supplierReturnIdParamSchema,
    response: 'SupplierReturnResponse',
  }),
  list({
    path: '/suppliers/balances',
    operationId: 'listSupplierBalances',
    tag: 'Supplier money',
    summary: 'List what the shop owes each supplier',
    query: supplierBalance.listSupplierBalancesQuerySchema,
    response: 'SupplierBalancePage',
  }),
  getOne({
    path: '/suppliers/{supplier_id}/balance',
    operationId: 'getSupplierBalance',
    tag: 'Supplier money',
    summary: 'Get what the shop owes one supplier',
    params: supplierBalance.supplierBalanceParamSchema,
    response: 'SupplierBalanceResponse',
  }),

  // ---------- Sales and customer money ----------
  {
    ...createMoney({
      path: '/sales',
      operationId: 'createSale',
      tag: 'Sales',
      summary: 'Record a sale',
      description:
        'Removes stock and issues the next bill number in one write. Going over a customer credit limit needs confirm_credit_limit: true; the sale then carries a warning.',
      body: sale.createSaleSchema,
      bodyName: 'CreateSaleRequest',
      response: 'SaleCreated',
    }),
    request: {
      headers: sale.saleIdempotencyHeaderSchema,
      body: sale.createSaleSchema,
      bodyName: 'CreateSaleRequest',
    },
    responses: {
      201: { body: 'SaleCreated', description: 'Created.' },
      200: { body: 'SaleResponse', description: REPLAY },
    },
  },
  {
    method: 'post',
    path: '/sales/preview',
    operationId: 'previewSale',
    tag: 'Sales',
    summary: 'Check a cart without saving it',
    description:
      'Prices the cart and lists every problem and the credit-limit warning, so the till can show them before Pay. Returns 200 even when the cart has problems.',
    request: { body: sale.previewSaleSchema, bodyName: 'PreviewSaleRequest' },
    responses: { 200: { body: 'SalePreviewResponse', description: 'The preview.' } },
    errors: [400],
  },
  list({
    path: '/sales',
    operationId: 'listSales',
    tag: 'Sales',
    summary: 'List sales',
    query: sale.listSalesQuerySchema,
    response: 'SalePage',
  }),
  getOne({
    path: '/sales/{sale_id}',
    operationId: 'getSale',
    tag: 'Sales',
    summary: 'Get a sale',
    params: sale.saleIdParamSchema,
    response: 'SaleResponse',
  }),
  getOne({
    path: '/sales/{sale_id}/receipt',
    operationId: 'getReceipt',
    tag: 'Sales',
    summary: 'Get a receipt to print or share',
    params: sale.saleIdParamSchema,
    response: 'ReceiptResponse',
  }),
  {
    method: 'post',
    path: '/sales/{sale_id}/void',
    operationId: 'voidSale',
    tag: 'Sales',
    summary: 'Void a sale rung up by mistake',
    description:
      'Returns every unit not already returned, refunds as credit first, and marks the sale voided. The body is optional.',
    request: {
      params: sale.saleIdParamSchema,
      headers: sale.saleIdempotencyHeaderSchema,
      body: sale.voidSaleSchema,
      bodyName: 'VoidSaleRequest',
      bodyOptional: true,
    },
    responses: {
      201: { body: 'SaleVoidResponse', description: 'Voided.' },
      200: { body: 'SaleVoidResponse', description: REPLAY },
    },
    errors: [400, 404, 409, 422],
  },
  createMoney({
    path: '/sale-returns',
    operationId: 'createSaleReturn',
    tag: 'Sales',
    summary: 'Record goods a customer brought back',
    description:
      'Refunds as credit first (up to what the customer owes), then cash. Stock goes back; latest_cost is unchanged.',
    body: saleReturn.createSaleReturnSchema,
    bodyName: 'CreateSaleReturnRequest',
    response: 'SaleReturnResponse',
  }),
  list({
    path: '/sale-returns',
    operationId: 'listSaleReturns',
    tag: 'Sales',
    summary: 'List sale returns, including void lines',
    query: saleReturn.listSaleReturnsQuerySchema,
    response: 'SaleReturnPage',
  }),
  getOne({
    path: '/sale-returns/{return_id}',
    operationId: 'getSaleReturn',
    tag: 'Sales',
    summary: 'Get a sale return',
    params: saleReturn.saleReturnIdParamSchema,
    response: 'SaleReturnResponse',
  }),
  createMoney({
    path: '/customer-payments',
    operationId: 'createCustomerPayment',
    tag: 'Customer money',
    summary: 'Record a payment from a customer',
    body: customerPayment.createCustomerPaymentSchema,
    bodyName: 'CreateCustomerPaymentRequest',
    response: 'CustomerPaymentResponse',
  }),
  list({
    path: '/customer-payments',
    operationId: 'listCustomerPayments',
    tag: 'Customer money',
    summary: 'List customer payments',
    query: customerPayment.listCustomerPaymentsQuerySchema,
    response: 'CustomerPaymentPage',
  }),
  getOne({
    path: '/customer-payments/{payment_id}',
    operationId: 'getCustomerPayment',
    tag: 'Customer money',
    summary: 'Get a customer payment',
    params: customerPayment.customerPaymentIdParamSchema,
    response: 'CustomerPaymentResponse',
  }),
  list({
    path: '/customers/balances',
    operationId: 'listCustomerBalances',
    tag: 'Customer money',
    summary: 'List what each customer owes',
    query: customerBalance.listCustomerBalancesQuerySchema,
    response: 'CustomerBalancePage',
  }),
  getOne({
    path: '/customers/{customer_id}/balance',
    operationId: 'getCustomerBalance',
    tag: 'Customer money',
    summary: 'Get what one customer owes',
    params: customerBalance.customerBalanceParamSchema,
    response: 'CustomerBalanceResponse',
  }),

  // ---------- Reports ----------
  {
    ...list({
      path: '/reports/sales-summary',
      operationId: 'getSalesSummary',
      tag: 'Reports',
      summary: 'Sales, profit and cash for a date range',
      query: report.salesSummaryQuerySchema,
      response: 'SalesSummaryResponse',
    }),
    responses: { 200: { body: 'SalesSummaryResponse', description: 'The summary.' } },
  },
  list({
    path: '/reports/top-products',
    operationId: 'listTopProducts',
    tag: 'Reports',
    summary: 'Best sellers for a date range',
    query: report.topProductsQuerySchema,
    response: 'TopProductPage',
  }),
  {
    ...list({
      path: '/reports/stock-value',
      operationId: 'getStockValue',
      tag: 'Reports',
      summary: 'Units on hand and their value at latest cost',
      query: report.emptyReportQuerySchema,
      response: 'StockValueResponse',
    }),
    responses: { 200: { body: 'StockValueResponse', description: 'The stock value.' } },
  },
  list({
    path: '/reports/low-stock',
    operationId: 'listLowStock',
    tag: 'Reports',
    summary: 'Products at or below their low-stock level',
    query: report.lowStockQuerySchema,
    response: 'LowStockPage',
  }),
  {
    ...list({
      path: '/reports/debts',
      operationId: 'getDebts',
      tag: 'Reports',
      summary: 'Totals owed to suppliers and by customers',
      query: report.emptyReportQuerySchema,
      response: 'DebtsResponse',
    }),
    responses: { 200: { body: 'DebtsResponse', description: 'The totals.' } },
  },
  {
    ...list({
      path: '/reports/dashboard',
      operationId: 'getDashboard',
      tag: 'Reports',
      summary: 'The figures on the home screen',
      query: report.emptyReportQuerySchema,
      response: 'DashboardResponse',
    }),
    responses: { 200: { body: 'DashboardResponse', description: 'Dashboard figures.' } },
  },
];
