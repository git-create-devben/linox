import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Bundle firebase-admin (and its jose/jwks-rsa chain) instead of loading it as an external
  // package: AWS Lambda (Netlify) blocks require() of the ESM-only jose at runtime.
  transpilePackages: ['firebase-admin', 'jwks-rsa', 'jose'],
  serverExternalPackages: ['@gradio/client', 'sharp'],
  // Admin product processing reads garment images from public/ on disk. Hosts like
  // Netlify serve public/ from the CDN, so ship those files with the server bundle too.
  outputFileTracingIncludes: {
    '/api/admin/**': ['./public/assets/**'],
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
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
        ],
      },
      {
        // Only content-hashed GLBs receive immutable caching; manifest.json stays revalidatable.
        source: '/assets/3d/local/:file(.*\\.[a-f0-9]{12}\\.glb)',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
      },
    ];
  },
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: 'reel-ref-try-the-look.vercel.app' },
      { protocol: 'https', hostname: 'images.higgs.ai' },
      { protocol: 'https', hostname: 'd8j0ntlcm91z4.cloudfront.net' },
      { protocol: 'https', hostname: 'firebasestorage.googleapis.com' },
      { protocol: 'https', hostname: '*.supabase.co' },
    ],
  },
};

export default nextConfig;
