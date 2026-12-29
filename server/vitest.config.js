// Purpose: Vitest settings. The setup file checks every test's API responses against the OpenAPI document.

import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    setupFiles: ['tests/setup/contract.js'],
  },
});
