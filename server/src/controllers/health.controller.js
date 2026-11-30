// Purpose: Handle the health check endpoint that confirms the API server is running.
// Returns a standard { data: ... } payload with status and current UTC timestamp.

/**
 * Respond with server health status and the current UTC timestamp.
 *
 * @param {import('express').Request} _req - Incoming HTTP request (unused).
 * @param {import('express').Response} res - Outgoing HTTP response.
 * @returns {import('express').Response} 200 JSON response with health data.
 */
export function getHealth(_req, res) {
  return res.status(200).json({
    data: {
      status: 'ok',
      timestamp: new Date().toISOString(),
    },
  });
}
