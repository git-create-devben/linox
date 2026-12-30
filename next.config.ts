import type { NextConfig } from 'next';
import { BASE_SECURITY_HEADERS, buildContentSecurityPolicy } from './src/lib/security-headers';

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Bundle firebase-admin (and its jose/jwks-rsa chain) instead of loading it as an external
  // package: AWS Lambda (Netlify) blocks require() of the ESM-only jose at runtime.
  transpilePackages: ['firebase-admin', 'jwks-rsa', 'jose'],
  serverExternalPackages: ['@gradio/client', 'sharp'],
  // Admin product processing reads garment images from public/ on disk. Hosts like
  // Netlify serve public/ from the CDN, so ship those files with the server bundle too.
  outputFileTracingIncludes: {
    '/api/admin/**': ['./public/assets/**'],
    // Pictures for AI apps are drawn with these fonts.
    '/api/mcp': ['./src/lib/mcp/fonts/**'],
  },
  async redirects() {
    return [
      {
        source: '/lookup',
        destination: '/lookbook',
        permanent: false,
      },
    ];
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: BASE_SECURITY_HEADERS,
      },
      {
        // API routes return data, not pages; uploaded files set a stricter policy themselves.
        source: '/((?!api/).*)',
        headers: [{ key: 'Content-Security-Policy', value: buildContentSecurityPolicy() }],
      },
      {
        // Its address holds an AI app's sign-in request, so other sites are told nothing. Not
        // `no-referrer`: some browsers then hide the Origin that our own routes check.
        source: '/oauth/authorize',
        headers: [{ key: 'Referrer-Policy', value: 'same-origin' }],
      },
      {
        // These addresses name orders, products and prepared changes. The same rule, for the same reason.
        source: '/admin/ai/:path*',
        headers: [{ key: 'Referrer-Policy', value: 'same-origin' }],
      },
      {
        // Only content-hashed GLBs receive immutable caching; manifest.json stays revalidatable.
        source: '/assets/3d/local/:file(.*\\.[a-f0-9]{12}\\.glb)',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
    ];
  },
  // No remote image hosts: the store does not use next/image, and an allowed host would let
  // anyone run images from it through our /_next/image proxy.
};

export default nextConfig;
