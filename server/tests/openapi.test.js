// Purpose: Keep docs/openapi.json true: valid OpenAPI 3.1, up to date, one entry per real route,
// and the right operations marked public. Response bodies are checked in every test by
// tests/helpers/contract.js.

import { readFile } from 'node:fs/promises';
import { Validator } from '@seriousme/openapi-schema-validator';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { buildOpenApiDocument } from '../src/openapi/document.js';
import { OPENAPI_FILE, renderOpenApiFile } from '../scripts/generate-openapi.js';
import { createTestApp } from './helpers/testApp.js';

const API_PREFIX = '/api/v1';
const document = buildOpenApiDocument();
const documented = Object.entries(document.paths).flatMap(([path, methods]) =>
  Object.keys(methods).map((method) => `${method.toUpperCase()} ${path}`),
);

/**
 * List the routes the API router really serves, as "METHOD /path/{param}".
 *
 * Express 5 keeps mount paths only as matcher functions, so each router's mount is found by
 * asking its matcher which documented prefix it accepts; inner route paths are plain strings.
 *
 * @returns {string[]} Served routes.
 */
function servedRoutes() {
  const app = createApp();
  const apiRouter = app.router.stack.find(
    (layer) => layer.handle?.stack && layer.matchers[0](API_PREFIX),
  ).handle;
  const prefixes = [
    ...new Set(Object.keys(document.paths).map((path) => `/${path.split('/')[1]}`)),
  ];

  return apiRouter.stack
    .filter((layer) => layer.handle?.stack)
    .flatMap((layer) => {
      const matches = prefixes.filter((prefix) => layer.matchers[0](prefix));
      if (matches.length !== 1) {
        return [`UNDOCUMENTED MOUNT (matches ${matches.length} documented prefixes)`];
      }
      return layer.handle.stack
        .filter((inner) => inner.route)
        .flatMap((inner) =>
          Object.keys(inner.route.methods).map((method) => {
            const path = `${matches[0]}${inner.route.path === '/' ? '' : inner.route.path}`;
            return `${method.toUpperCase()} ${path.replace(/:(\w+)/g, '{$1}')}`;
          }),
        );
    });
}

describe('OpenAPI document', () => {
  it('is a valid OpenAPI 3.1 document', async () => {
    const result = await new Validator().validate(structuredClone(document));
    expect(result.errors ?? []).toEqual([]);
    expect(result.valid).toBe(true);
  });

  it('matches the committed docs/openapi.json (run "npm run openapi" after API changes)', async () => {
    const committed = await readFile(OPENAPI_FILE, 'utf8');
    expect(committed === renderOpenApiFile()).toBe(true);
  });

  it('documents every served route, and serves every documented one', () => {
    const served = servedRoutes();
    expect(served.filter((route) => !documented.includes(route))).toEqual([]);
    expect(documented.filter((route) => !served.includes(route))).toEqual([]);
    expect(served).toHaveLength(64);
  });

  it('has a unique operationId for every operation', () => {
    const ids = Object.values(document.paths).flatMap((methods) =>
      Object.values(methods).map((operation) => operation.operationId),
    );
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('OpenAPI security', () => {
  let app;
  let cleanup;

  beforeEach(async () => {
    ({ app, cleanup } = await createTestApp());
  });

  afterEach(async () => {
    await cleanup();
  });

  it('marks exactly the operations that work without a token as public', async () => {
    const results = [];
    for (const [path, methods] of Object.entries(document.paths)) {
      for (const [method, operation] of Object.entries(methods)) {
        const url = `${API_PREFIX}${path.replace(/\{\w+\}/g, '00000000-0000-4000-8000-000000000000')}`;
        const res = await request(app)[method](url).send({});
        const isPublic = Array.isArray(operation.security) && operation.security.length === 0;
        results.push([operation.operationId, isPublic, res.status === 401]);
      }
    }
    // Why: A public operation must never answer 401 without a token; every other one must.
    expect(results.filter(([, isPublic, got401]) => isPublic === got401)).toEqual([]);
    expect(results.filter(([, isPublic]) => isPublic).map(([id]) => id)).toEqual([
      'getHealth',
      'login',
    ]);
  });
});
