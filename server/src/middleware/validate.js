// Purpose: Provide Express middleware that validates incoming request data using Zod 4 schemas.
// Invalid requests are turned into a 400 AppError so every error uses the same JSON format.
// Supports two call styles:
//   validate(schema, 'body' | 'query' | 'params')       (brands/levels style)
//   validate({ body?, query?, params? })                (multi-target style)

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
 * Create an Express middleware that validates part(s) of the request against Zod 4 schema(s).
 *
 * @param {import('zod').ZodType | { body?: import('zod').ZodType, query?: import('zod').ZodType, params?: import('zod').ZodType }} schemaOrMap
 *   Either a single Zod schema, or an object mapping request targets to schemas.
 * @param {'body' | 'query' | 'params'} [target='body'] - Target used when passing a single schema.
 * @returns {import('express').RequestHandler} Express middleware function.
 */
export function validate(schemaOrMap, target = 'body') {
  const map =
    typeof schemaOrMap?.safeParse === 'function' ? { [target]: schemaOrMap } : schemaOrMap;

  const targets = Object.keys(map).filter((key) => map[key]);

  return (req, _res, next) => {
    const parsed = {};
    for (const key of targets) {
      const result = map[key].safeParse(req[key]);
      if (!result.success) {
        const message = formatZodIssues(result.error.issues);
        return next(new AppError(400, 'VALIDATION_ERROR', message));
      }
      parsed[key] = result.data;
    }
    req.validated = { ...req.validated, ...parsed };
    return next();
  };
}
