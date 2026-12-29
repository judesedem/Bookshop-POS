// Purpose: Define read-only GET routes for /api/v1/reports with strict Zod 4 query validation.
// Every endpoint is strictly GET-only and never modifies data in the store.

import { Router } from 'express';
import { createReportController } from '../controllers/report.controller.js';
import { validate } from '../middleware/validate.js';
import {
  emptyReportQuerySchema,
  lowStockQuerySchema,
  salesSummaryQuerySchema,
  topProductsQuerySchema,
} from '../schemas/report.schema.js';
import { createReportService } from '../services/report.service.js';

/**
 * Create the Express router for read-only report endpoints.
 *
 * @param {import('../store/index.js').store} store - Data store instance injected from createApp().
 * @returns {import('express').Router} Configured Express router for /reports.
 */
export function createReportRouter(store) {
  const router = Router();
  const reportService = createReportService(store);
  const reportController = createReportController(reportService);

  router.get(
    '/sales-summary',
    validate(salesSummaryQuerySchema, 'query'),
    reportController.salesSummary,
  );
  router.get(
    '/top-products',
    validate(topProductsQuerySchema, 'query'),
    reportController.topProducts,
  );
  router.get(
    '/stock-value',
    validate(emptyReportQuerySchema, 'query'),
    reportController.stockValue,
  );
  router.get('/low-stock', validate(lowStockQuerySchema, 'query'), reportController.lowStock);
  router.get('/debts', validate(emptyReportQuerySchema, 'query'), reportController.debts);
  router.get('/dashboard', validate(emptyReportQuerySchema, 'query'), reportController.dashboard);

  return router;
}
