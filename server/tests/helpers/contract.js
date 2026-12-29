// Purpose: Check every API response the tests receive against the OpenAPI document.
// createTestApp() routes all traffic through checkResponses(); tests/setup/contract.js fails the
// test that received a response the document does not describe.

import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { buildOpenApiDocument } from '../../src/openapi/document.js';

const API_PREFIX = '/api/v1';
const DOCUMENT_ID = 'openapi.json';

const document = buildOpenApiDocument();
const ajv = new Ajv2020({ allErrors: true, strict: true, strictRequired: false });
addFormats(ajv);
// Why: "components" is OpenAPI, not JSON Schema; declaring it keeps strict mode for everything else.
ajv.addVocabulary(['components']);
// Why: Components refer to each other as "#/components/schemas/X", so they are added as one
// schema with an id; each response then compiles as a $ref into it.
ajv.addSchema({ $id: DOCUMENT_ID, components: { schemas: document.components.schemas } });

const validators = new Map();

/**
 * Compile (once) the validator for a component.
 *
 * @param {string} ref - "#/components/schemas/X".
 * @returns {import('ajv').ValidateFunction} Validator.
 */
function validatorFor(ref) {
  if (!validators.has(ref)) {
    validators.set(ref, ajv.compile({ $ref: `${DOCUMENT_ID}${ref}` }));
  }
  return validators.get(ref);
}

/**
 * Resolve a response object, following a $ref into components.responses.
 *
 * @param {Record<string, unknown>} response - Response object or $ref.
 * @returns {string} The schema $ref of its JSON body.
 */
function bodyRef(response) {
  const resolved = response.$ref
    ? document.components.responses[response.$ref.split('/').pop()]
    : response;
  return resolved.content['application/json'].schema.$ref;
}

// Why: A literal segment beats a parameter, the way Express matches /customers/balances before
// /customers/{id} (the balance router is mounted first).
const routes = Object.entries(document.paths)
  .flatMap(([path, methods]) =>
    Object.entries(methods).map(([method, operation]) => ({
      method: method.toUpperCase(),
      path,
      operation,
      params: (path.match(/\{/g) ?? []).length,
      pattern: new RegExp(
        `^${API_PREFIX}${path.replace(/\{\w+\}/g, '[^/]+')}/?$`.replace(/\//g, '\\/'),
      ),
    })),
  )
  .sort((a, b) => a.params - b.params);

/** Problems found since the last takeViolations() call. */
let violations = [];

/**
 * Return and clear the problems found so far.
 *
 * @returns {string[]} One line per bad response.
 */
export function takeViolations() {
  const found = violations;
  violations = [];
  return found;
}

/**
 * Check one response against the document and record any problem.
 *
 * @param {string} method - HTTP method.
 * @param {string} path - Request path without the query string.
 * @param {number} status - Response status.
 * @param {unknown} body - Parsed JSON body.
 * @returns {void}
 */
export function checkResponse(method, path, status, body) {
  const label = `${method} ${path} → ${status}`;
  const route = routes.find((item) => item.method === method && item.pattern.test(path));

  let ref;
  if (!route) {
    // Why: Unknown routes still get the standard error envelope from the not-found handler.
    ref = '#/components/schemas/ErrorResponse';
  } else {
    const response = route.operation.responses[status];
    if (!response) {
      violations.push(
        `${label}: status ${status} is not documented for ${route.operation.operationId} in src/openapi/operations.js.`,
      );
      return;
    }
    ref = bodyRef(response);
  }

  const validate = validatorFor(ref);
  if (!validate(body)) {
    const problems = validate.errors
      .map(
        (error) =>
          `${error.instancePath || '(body)'} ${error.message} ${JSON.stringify(error.params)}`,
      )
      .join('; ');
    violations.push(`${label}: does not match ${ref.split('/').pop()}: ${problems}`);
  }
}

/**
 * Express middleware that checks every JSON response sent through it.
 *
 * @returns {import('express').RequestHandler} Middleware.
 */
export function checkResponses() {
  return (req, res, next) => {
    // Why: Express rewrites req.path inside each router, so keep the full path from here.
    const { method, path } = req;
    const json = res.json.bind(res);
    res.json = (body) => {
      // Why: Check a copy, so the test still receives exactly what the server sent, and never let
      // a fault in the checker change the response: report it as a violation instead.
      try {
        checkResponse(method, path, res.statusCode, structuredClone(body));
      } catch (error) {
        violations.push(`${method} ${path}: contract check failed: ${error.message}`);
      }
      return json(body);
    };
    next();
  };
}
