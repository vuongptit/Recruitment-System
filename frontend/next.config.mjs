/** @type {import('next').NextConfig} */
export default {
  output: process.env.MOCK_PREVIEW === 'true' ? undefined : 'standalone',
  // The frontend and mock API are separate Next processes in the same project.
  // Never let their compilers overwrite one another's manifests and chunks.
  distDir: process.env.NEXT_E2E === 'true' ? '.next-e2e'
    : process.env.MOCK_API === 'true' && process.env.MOCK_PREVIEW !== 'true' ? '.next-mock-api'
    : process.env.MOCK_PREVIEW === 'true' ? '.next-mock' : '.next',
  async headers() {
    return [{
      source: '/fonts/:path*',
      headers: [{ key: 'Cache-Control', value: 'public, max-age=86400' }],
    }];
  },
  async rewrites() {
    const gateway = (process.env.API_INTERNAL_BASE_URL || 'http://localhost:8080')
      .replace(/\/+$/, '').replace(/\/api$/, '');
    const apiDestination = process.env.MOCK_API === 'true'
      ? '/api/mock-data/:path*'
      : `${gateway}/api/:path*`;
    return { afterFiles: [
      // OAuth redirects and path-scoped cookies use Auth's canonical paths.
      // Keep the browser on the frontend origin throughout the handshake.
      { source: '/auth/google/:path*', destination: `${gateway}/auth/google/:path*` },
      { source: '/auth/oauth2/:path*', destination: `${gateway}/auth/oauth2/:path*` },
    ], fallback: [
      // Local API handlers, including dynamic PDF preview routes, must resolve
      // before forwarding unmatched API paths to the gateway.
      { source: '/api/:path*', destination: apiDestination },
    ] };
  },
};
