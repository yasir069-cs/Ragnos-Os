function getApiOrigin(value: string | undefined): string | undefined {
  if (!value?.trim()) return undefined;

  const origin = URL.parse(value.trim());
  if (!origin || origin.protocol !== 'https:' || origin.username || origin.password ||
      origin.pathname !== '/' || origin.search || origin.hash) {
    throw new Error('RAGNOS_API_ORIGIN must be an HTTPS origin without credentials, path, query, or fragment.');
  }

  return origin.origin;
}

const apiOrigin = getApiOrigin(process.env.RAGNOS_API_ORIGIN);
const apiPrefixes = ['/api/auth', '/api/oracle/v1'];

export const config = {
  rewrites: apiOrigin ? apiPrefixes.map((prefix) => ({
    source: `${prefix}/:path*`,
    destination: `${apiOrigin}${prefix}/:path*`,
  })) : [],
};
