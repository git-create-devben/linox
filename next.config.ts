import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  serverExternalPackages: ['@gradio/client', 'sharp'],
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
