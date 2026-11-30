// Purpose: Provide Express middleware that validates incoming request data using Zod 4 schemas.
// Invalid requests are turned into a 400 AppError so every error uses the same JSON format.

import { AppError } from '../errors/AppError.js';

/**
 * Format Zod 4 validation issues into a single readable error message.
 *
 * @param {Array<{ path: Array<string | number>, message: string }>} issues - Issues from result.error.issues.
 * @returns {string} Semicolon-separated list of field paths and messages.
 */
export function formatZodIssues(issues) {
  return issues
    .map((issue) => {
      const fieldPath = issue.path.join('.');
      return fieldPath ? `${fieldPath}: ${issue.message}` : issue.message;
    })
    .join('; ');
}

/**
 * Create an Express middleware that validates a part of the request against a Zod 4 schema.
 *
 * @param {import('zod').ZodType} schema - Zod 4 schema to validate the request data against.
 * @param {'body' | 'query' | 'params'} [target='body'] - Which part of req to validate.
 * @returns {import('express').RequestHandler} Express middleware function.
 */
export function validate(schema, target = 'body') {
  return (req, _res, next) => {
    // Why: safeParse never throws, letting us inspect result.error.issues (Zod 4 API)
    // and forward a clean 400 AppError to the central error handler.
    const result = schema.safeParse(req[target]);

    if (!result.success) {
      const message = formatZodIssues(result.error.issues);
      return next(new AppError(400, 'VALIDATION_ERROR', message));
    }

    // Why: Express 5 defines req.query as a read-only getter, so mutating req properties
    // inconsistently is error-prone. Storing all parsed data under req.validated
    // (req.validated.body, req.validated.query, req.validated.params) gives controllers
    // one predictable place to read validated input without touching raw req.body.
    req.validated = {
      ...req.validated,
      [target]: result.data,
    };

    return next();
  };
}
