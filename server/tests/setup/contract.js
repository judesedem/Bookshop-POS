// Purpose: Fail any test that received a response docs/openapi.json does not describe.
// Registered in vitest.config.js; the checks themselves live in tests/helpers/contract.js.

import { afterEach } from 'vitest';
import { takeViolations } from '../helpers/contract.js';

afterEach(() => {
  const violations = takeViolations();
  if (violations.length > 0) {
    throw new Error(
      `Responses that do not match docs/openapi.json (fix the code or src/openapi/):\n- ${violations.join('\n- ')}`,
    );
  }
});
