// Purpose: Export the shared default data store instance and the store factory for tests.
// Repositories import from this file so the whole server reads and writes one store instance.

import { COLLECTION_NAMES, createEmptyState, createJsonStore } from './jsonStore.js';

export const store = createJsonStore();

export const { init, read, transaction, waitForIdle, getFilePath } = store;

export { COLLECTION_NAMES, createEmptyState, createJsonStore };
