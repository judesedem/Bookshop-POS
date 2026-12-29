// Purpose: Combine all v1 API feature routers under a single /api/v1 Express router.
// Applies requireAuth in one place so every route except GET /health and POST /auth/login is protected automatically.

import { Router } from 'express';
import { loadConfig } from '../config/env.js';
import { createAuthController } from '../controllers/auth.controller.js';
import { createRequireAuth } from '../middleware/requireAuth.js';
import { createAuthService } from '../services/auth.service.js';
import { store as defaultStore } from '../store/index.js';
import { createProtectedAuthRouter, createPublicAuthRouter } from './auth.routes.js';
import { createAttributeRouter } from './attribute.routes.js';
import { createBrandRouter } from './brand.routes.js';
import { createCustomerRouter } from './customer.routes.js';
import { createCustomerBalanceRouter } from './customerBalance.routes.js';
import { createCustomerPaymentRouter } from './customerPayment.routes.js';
import { createDeliveryRouter } from './delivery.routes.js';
import { createHealthRouter } from './health.routes.js';
import { createLevelRouter } from './level.routes.js';
import { createProductRouter } from './product.routes.js';
import { createReportRouter } from './report.routes.js';
import { createSaleRouter } from './sale.routes.js';
import { createSaleReturnRouter } from './saleReturn.routes.js';
import { createStockAdjustmentRouter } from './stockAdjustment.routes.js';
import { createSupplierRouter } from './supplier.routes.js';
import { createSupplierBalanceRouter } from './supplierBalance.routes.js';
import { createSupplierPaymentRouter } from './supplierPayment.routes.js';
import { createSupplierReturnRouter } from './supplierReturn.routes.js';

/**
 * Create the root v1 API router mounted at /api/v1.
 *
 * @param {{
 *   store?: import('../store/index.js').store,
 *   config?: ReturnType<typeof loadConfig>,
 *   loginRateLimit?: { windowMs?: number, limit?: number },
 * }} [options={}] - Optional dependencies for app wiring and tests.
 * @returns {import('express').Router} Express router with all v1 endpoints registered.
 */
export function createApiRouter({
  store = defaultStore,
  config = loadConfig(),
  loginRateLimit,
} = {}) {
  const router = Router();
  const authService = createAuthService(config);
  const authController = createAuthController(authService);
  const requireAuth = createRequireAuth({
    jwtSecret: config.jwtSecret,
    jwtExpiresIn: config.jwtExpiresIn,
  });

  // Public routes (no Bearer token required):
  router.use('/health', createHealthRouter());
  router.use(
    '/auth',
    createPublicAuthRouter({
      authController,
      loginRateLimit: { limit: config.loginRateLimitMax, ...loginRateLimit },
    }),
  );

  // Why: Mounting requireAuth once here protects every route below automatically,
  // so teammates cannot accidentally forget authentication on a new resource.
  router.use(requireAuth);

  // Protected routes (Bearer token required):
  router.use('/auth', createProtectedAuthRouter({ authController }));
  router.use('/attributes', createAttributeRouter(store));
  router.use('/brands', createBrandRouter(store));
  router.use('/customer-payments', createCustomerPaymentRouter(store));
  // Why: Mount the balance routers before the CRUD routers so /customers/balances and
  // /suppliers/balances are matched before /:id (which would reject "balances" as a UUID).
  router.use('/customers', createCustomerBalanceRouter(store));
  router.use('/customers', createCustomerRouter(store));
  router.use('/deliveries', createDeliveryRouter(store));
  router.use('/levels', createLevelRouter(store));
  router.use('/products', createProductRouter(store));
  router.use('/reports', createReportRouter(store));
  router.use('/sale-returns', createSaleReturnRouter(store));
  router.use('/sales', createSaleRouter(store, { shop: config.shop }));
  router.use('/stock-adjustments', createStockAdjustmentRouter(store));
  router.use('/supplier-payments', createSupplierPaymentRouter(store));
  router.use('/supplier-returns', createSupplierReturnRouter(store));
  router.use('/suppliers', createSupplierBalanceRouter(store));
  router.use('/suppliers', createSupplierRouter(store));

  return router;
}
