// Purpose: Define Express routes for /api/v1/customers/balances and /api/v1/customers/:customer_id/balance.
// Registers /balances before /:customer_id/balance so the static path is never swallowed as an ID.

import { Router } from 'express';
import { createCustomerBalanceController } from '../controllers/customerBalance.controller.js';
import { validate, validateRequest } from '../middleware/validate.js';
import {
  customerBalanceParamSchema,
  listCustomerBalancesQuerySchema,
} from '../schemas/customerBalance.schema.js';
import { createCustomerBalanceService } from '../services/customerBalance.service.js';

/**
 * Create the Express router for customer balance endpoints mounted under /customers.
 *
 * @param {import('../store/index.js').store} store - Data store instance injected from createApp().
 * @returns {import('express').Router} Configured Express router for customer balances.
 */
export function createCustomerBalanceRouter(store) {
  const router = Router();
  const balanceService = createCustomerBalanceService(store);
  const balanceController = createCustomerBalanceController(balanceService);

  // Why: Register the static /balances route BEFORE any /:customer_id route so Express
  // never mistakes the literal word "balances" for a customer_id parameter.
  router.get(
    '/balances',
    validateRequest({ query: listCustomerBalancesQuerySchema }),
    balanceController.listBalances,
  );
  router.get(
    '/:customer_id/balance',
    validate(customerBalanceParamSchema, 'params'),
    balanceController.getBalance,
  );

  return router;
}
