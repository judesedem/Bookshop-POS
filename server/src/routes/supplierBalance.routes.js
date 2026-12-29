// Purpose: Define Express routes for /api/v1/suppliers/balances and /api/v1/suppliers/:supplier_id/balance.
// Registers /balances before /:supplier_id/balance so the static path is never swallowed as an ID.

import { Router } from 'express';
import { createSupplierBalanceController } from '../controllers/supplierBalance.controller.js';
import { validate, validateRequest } from '../middleware/validate.js';
import {
  supplierBalanceParamSchema,
  listSupplierBalancesQuerySchema,
} from '../schemas/supplierBalance.schema.js';
import { createSupplierBalanceService } from '../services/supplierBalance.service.js';

/**
 * Create the Express router for supplier balance endpoints mounted under /suppliers.
 *
 * @param {import('../store/index.js').store} store - Data store instance injected from createApp().
 * @returns {import('express').Router} Configured Express router for supplier balances.
 */
export function createSupplierBalanceRouter(store) {
  const router = Router();
  const balanceService = createSupplierBalanceService(store);
  const balanceController = createSupplierBalanceController(balanceService);

  // Why: Register the static /balances route BEFORE any /:supplier_id route so Express
  // never mistakes the literal word "balances" for a supplier_id parameter.
  router.get(
    '/balances',
    validateRequest({ query: listSupplierBalancesQuerySchema }),
    balanceController.listBalances,
  );
  router.get(
    '/:supplier_id/balance',
    validate(supplierBalanceParamSchema, 'params'),
    balanceController.getBalance,
  );

  return router;
}
