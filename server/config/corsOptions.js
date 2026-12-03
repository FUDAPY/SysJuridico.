function normalizeOrigin(origin) {
  const parsed = new URL(origin);
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.origin !== origin.replace(/\/$/, '')) {
    throw new Error(`CORS_ORIGINS contains an invalid origin: ${origin}`);
  }
  return parsed.origin;
}

function getAllowedOrigins(env = process.env) {
  const origins = new Set(
    String(env.CORS_ORIGINS || '')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean)
      .map(normalizeOrigin)
  );

  if (env.NODE_ENV !== 'production') {
    for (const origin of ['http://localhost:3000', 'http://localhost:4000', 'http://localhost:5173']) {
      origins.add(origin);
    }
  }
  return origins;
}

function createCorsOptions(env = process.env) {
  const allowedOrigins = getAllowedOrigins(env);
  return {
    credentials: true,
    origin(origin, callback) {
      callback(null, !origin || allowedOrigins.has(origin));
    },
  };
}

module.exports = { createCorsOptions, getAllowedOrigins };
