// Purpose: The same formatting as the server (server/prettier.config.js).
export default {
  semi: true,
  singleQuote: true,
  trailingComma: 'all',
  printWidth: 100,
  // Why: Git on Windows checks files out with CRLF line endings and commits them with LF, so accept both.
  endOfLine: 'auto',
};
