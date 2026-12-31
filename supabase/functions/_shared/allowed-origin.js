export const allowedOrigins = Object.freeze([
  'http://localhost:5174',
  'https://exo-pitwall.vercel.app',
]);

export const isAllowedOrigin = origin => typeof origin === 'string' && allowedOrigins.includes(origin);

export const corsHeaders = (origin, baseHeaders) => isAllowedOrigin(origin)
  ? {...baseHeaders, 'Access-Control-Allow-Origin': origin}
  : {...baseHeaders};
