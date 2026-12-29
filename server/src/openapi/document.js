// Purpose: Build the OpenAPI 3.1 document from src/openapi/operations.js and responses.js.
// Run "npm run openapi" to write docs/openapi.json; tests/openapi.test.js fails if that file is stale.

import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { operations } from './operations.js';
import { responseBodies, responseRegistry } from './responses.js';

const COMPONENT_URI = (id) => `#/components/schemas/${id}`;
const JSON_TYPE = 'application/json';

const { version } = JSON.parse(
  readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
);

const DESCRIPTION = `API for the Book Shop POS: one shopkeeper, books and stationery, cash and credit sales.

**Conventions** (details in server/README.md, "Conventions"):

- **Auth:** every operation except \`GET /health\` and \`POST /auth/login\` needs \`Authorization: Bearer <token>\` from \`POST /auth/login\`.
- **Money** is integer pesewas (GH₵12.50 = 1250). **Times** are ISO 8601 UTC.
- **Lists** return \`{ data, meta }\` with \`page\` and \`limit\` query parameters. **Single records** return \`{ data }\`.
- **Errors** return \`{ error: { code, message, details? } }\`. Each detail names a \`field\` and \`location\`, so a form can show it next to the right input.
- **Idempotency-Key:** money and stock writes need a new UUID per submission. Reuse it on every retry: a repeat returns the first result with 200, and the same key with a different body returns 422.
- **Nothing is deleted.** Set \`active: false\` to hide a record; correct mistakes with returns, voids and adjustments.`;

const TAGS = [
  ['System', 'Liveness.'],
  ['Auth', 'Log in and check the token.'],
  ['Suppliers', 'Suppliers and publishers.'],
  ['Customers', 'Customers and other book sellers.'],
  ['Catalogue', 'Products and the pick lists they use: levels, brands, attributes.'],
  ['Stock', 'Deliveries and stock adjustments.'],
  ['Supplier money', 'Payments, returns and balances with suppliers.'],
  ['Sales', 'The till: preview, sale, receipt, returns and voids.'],
  ['Customer money', 'Customer payments and balances.'],
  ['Reports', 'Sales, stock, debts and the dashboard.'],
];

const ERROR_RESPONSES = {
  400: ['BadRequest', 'The request is invalid. "details" lists every problem by field.'],
  401: ['Unauthorized', 'No token, or the token is invalid or expired. Log in again.'],
  404: ['NotFound', 'The record in the path does not exist.'],
  409: [
    'Conflict',
    'The request clashes with current data, e.g. a duplicate name or not enough stock.',
  ],
  422: ['UnprocessableEntity', 'This Idempotency-Key was already used with a different body.'],
  429: ['TooManyRequests', 'Too many requests. Wait and try again.'],
  500: ['InternalError', 'Something went wrong on the server. Nothing was saved.'],
};

/** Header names as clients send them; Express lowercases them before validation. */
const HEADER_NAMES = { 'idempotency-key': 'Idempotency-Key' };

/** Formats whose meaning is standard, so the regex Zod adds next to them is noise. */
const STANDARD_FORMATS = new Set(['uuid', 'date-time', 'date', 'email']);

/**
 * Remove the regex Zod writes next to standard formats, everywhere in a JSON Schema.
 *
 * @param {unknown} node - JSON Schema or part of one.
 * @returns {unknown} The same node, cleaned in place.
 */
function dropFormatPatterns(node) {
  if (Array.isArray(node)) {
    node.forEach(dropFormatPatterns);
  } else if (node && typeof node === 'object') {
    if (STANDARD_FORMATS.has(node.format)) {
      delete node.pattern;
    }
    Object.values(node).forEach(dropFormatPatterns);
  }
  return node;
}

/**
 * Convert one Zod schema to a JSON Schema fragment fit for embedding in the document.
 *
 * @param {z.ZodType} schema - Zod schema.
 * @param {'input' | 'output'} io - "input" for requests (before transforms), "output" for responses.
 * @returns {Record<string, unknown>} JSON Schema without $schema.
 */
function toSchema(schema, io) {
  const json = z.toJSONSchema(schema, { io, unrepresentable: 'any' });
  delete json.$schema;
  return dropFormatPatterns(json);
}

/**
 * Convert a whole registry so components refer to each other with $ref.
 *
 * @param {z.core.$ZodRegistry} registry - Registry whose schemas have ids.
 * @param {'input' | 'output'} io - Conversion direction.
 * @returns {Record<string, Record<string, unknown>>} Components by id.
 */
function toComponents(registry, io) {
  const { schemas } = z.toJSONSchema(registry, { uri: COMPONENT_URI, io, unrepresentable: 'any' });
  return Object.fromEntries(
    Object.entries(schemas).map(([id, { $schema: _s, $id: _i, ...rest }]) => [
      id,
      dropFormatPatterns(rest),
    ]),
  );
}

/**
 * Turn a params, query or headers object schema into OpenAPI parameter objects.
 *
 * @param {z.ZodType | undefined} schema - Object schema.
 * @param {'path' | 'query' | 'header'} location - Where the parameters go.
 * @returns {object[]} Parameter objects.
 */
function toParameters(schema, location) {
  if (!schema) {
    return [];
  }
  const json = toSchema(schema, 'input');
  const required = new Set(json.required ?? []);
  return Object.entries(json.properties ?? {}).map(([name, { description, ...rest }]) => ({
    name: location === 'header' ? (HEADER_NAMES[name] ?? name) : name,
    in: location,
    required: location === 'path' || required.has(name),
    ...(description ? { description } : {}),
    schema: rest,
  }));
}

/**
 * Build the OpenAPI 3.1 document.
 *
 * @returns {Record<string, unknown>} The document, ready for JSON.stringify.
 */
export function buildOpenApiDocument() {
  const requestRegistry = z.registry();
  for (const operation of operations) {
    const { body, bodyName } = operation.request ?? {};
    if (body) {
      if (!bodyName) {
        throw new Error(`${operation.operationId}: a request body needs a bodyName.`);
      }
      requestRegistry.add(body, { id: bodyName });
    }
  }

  const paths = {};
  for (const operation of operations) {
    const { request = {} } = operation;
    const pathParams = [...operation.path.matchAll(/\{(\w+)\}/g)].map((match) => match[1]);
    const parameters = [
      ...toParameters(request.params, 'path'),
      ...toParameters(request.query, 'query'),
      ...toParameters(request.headers, 'header'),
    ];
    const declared = parameters.filter((item) => item.in === 'path').map((item) => item.name);
    if (pathParams.join() !== declared.join()) {
      throw new Error(
        `${operation.operationId}: path ${operation.path} names {${pathParams}} but the params schema has {${declared}}.`,
      );
    }

    const responses = {};
    for (const [status, { body, description }] of Object.entries(operation.responses)) {
      if (!responseBodies[body]) {
        throw new Error(`${operation.operationId}: unknown response body "${body}".`);
      }
      responses[status] = {
        description,
        content: { [JSON_TYPE]: { schema: { $ref: COMPONENT_URI(body) } } },
      };
    }
    const errorStatuses = new Set([
      ...operation.errors,
      ...(operation.public ? [] : [401]),
      429,
      500,
    ]);
    for (const status of [...errorStatuses].sort()) {
      responses[status] = { $ref: `#/components/responses/${ERROR_RESPONSES[status][0]}` };
    }

    paths[operation.path] ??= {};
    paths[operation.path][operation.method] = {
      operationId: operation.operationId,
      tags: [operation.tag],
      summary: operation.summary,
      ...(operation.description ? { description: operation.description } : {}),
      ...(operation.public ? { security: [] } : {}),
      ...(parameters.length ? { parameters } : {}),
      ...(request.body
        ? {
            requestBody: {
              required: !request.bodyOptional,
              content: { [JSON_TYPE]: { schema: { $ref: COMPONENT_URI(request.bodyName) } } },
            },
          }
        : {}),
      responses,
    };
  }

  return {
    openapi: '3.1.1',
    info: {
      title: 'Book Shop POS API',
      version,
      description: DESCRIPTION,
    },
    servers: [{ url: '/api/v1', description: 'Same origin as the app.' }],
    security: [{ bearerAuth: [] }],
    tags: TAGS.map(([name, description]) => ({ name, description })),
    paths,
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description: 'The token from POST /auth/login.',
        },
      },
      responses: Object.fromEntries(
        Object.values(ERROR_RESPONSES).map(([name, description]) => [
          name,
          {
            description,
            content: { [JSON_TYPE]: { schema: { $ref: COMPONENT_URI('ErrorResponse') } } },
          },
        ]),
      ),
      schemas: {
        ...toComponents(responseRegistry, 'output'),
        ...toComponents(requestRegistry, 'input'),
      },
    },
  };
}
