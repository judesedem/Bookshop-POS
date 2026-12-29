// Purpose: Provide Express middleware that validates incoming request data using Zod 4 schemas.
// Invalid requests become a 400 AppError with a summary message and one detail per field problem.

import { AppError } from '../errors/AppError.js';
import { detail } from '../errors/fieldErrors.js';

/**
 * Join Zod issues into one readable summary (kept for logs and older clients).
 *
 * @param {Array<{ path: PropertyKey[], message: string }>} issues - Zod 4 issues.
 * @returns {string} "field: message; field: message".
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
 * Turn Zod issues into field details a form can map to its inputs.
 *
 * @param {Array<Record<string, any>>} issues - Zod 4 issues.
 * @param {'body' | 'query' | 'params' | 'headers'} location - Part of the request that was checked.
 * @returns {import('../errors/AppError.js').ErrorDetail[]} One detail per problem.
 */
export function toValidationDetails(issues, location) {
  return issues.flatMap((issue) => {
    const path = issue.path.map(String);

    // Why: Zod reports all unknown keys in one issue; a form needs one entry per field name.
    if (issue.code === 'unrecognized_keys') {
      return issue.keys.map((key) =>
        detail([...path, key].join('.'), 'UNKNOWN_FIELD', `Unknown field "${key}".`, {}, location),
      );
    }

    // Why: A body sent as text/plain (or not at all) reaches us as undefined. Say what to fix.
    if (path.length === 0 && issue.code === 'invalid_type' && location === 'body') {
      return [
        detail(
          null,
          'INVALID_TYPE',
          'Request body must be a JSON object. Send it with Content-Type: application/json.',
          {},
          location,
        ),
      ];
    }

    return [
      detail(
        path.length > 0 ? path.join('.') : null,
        String(issue.code).toUpperCase(),
        issue.message,
        {},
        location,
      ),
    ];
  });
}

/**
 * Validate several parts of the request in one pass, reporting every problem across all of them.
 *
 * @param {Partial<Record<'params' | 'headers' | 'query' | 'body', import('zod').ZodType>>} schemas
 *   One schema per part to check.
 * @returns {import('express').RequestHandler} Express middleware.
 */
export function validateRequest(schemas) {
  // Why: Check in URL-to-body order so the summary message reads params, headers, query, body.
  const targets = ['params', 'headers', 'query', 'body'].filter((target) => schemas[target]);

  return (req, _res, next) => {
    const details = [];
    const messages = [];
    const parsed = {};

    // Why: Check every part before failing, so a missing Idempotency-Key does not hide the body
    // errors and the form can show all of its problems after one submit.
    for (const target of targets) {
      // Why: safeParse never throws, letting us read result.error.issues (Zod 4 API).
      const result = schemas[target].safeParse(req[target]);
      if (result.success) {
        parsed[target] = result.data;
        continue;
      }
      const partDetails = toValidationDetails(result.error.issues, target);
      const isWholeBodyWrong = target === 'body' && partDetails.some((item) => item.field === null);
      details.push(...partDetails);
      messages.push(
        isWholeBodyWrong ? partDetails[0].message : formatZodIssues(result.error.issues),
      );
    }

    if (details.length > 0) {
      return next(new AppError(400, 'VALIDATION_ERROR', messages.join('; '), details));
    }

    // Why: Express 5 defines req.query as a read-only getter, so all parsed data lives under
    // req.validated (body, query, params, headers), giving controllers one predictable place to read.
    req.validated = { ...req.validated, ...parsed };
    return next();
  };
}

/**
 * Validate one part of the request and store the parsed result on req.validated.
 *
 * @param {import('zod').ZodType} schema - Zod 4 schema.
 * @param {'body' | 'query' | 'params' | 'headers'} [target='body'] - Part of the request to check.
 * @returns {import('express').RequestHandler} Express middleware.
 */
export function validate(schema, target = 'body') {
  return validateRequest({ [target]: schema });
}
