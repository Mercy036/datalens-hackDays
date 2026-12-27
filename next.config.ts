import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    serverActions: {
      bodySizeLimit: '4mb',
    },
    optimizePackageImports: [
      'lucide-react',
      'recharts',
      'framer-motion',
      'react-icons',
      '@radix-ui/react-dialog',
      '@radix-ui/react-tooltip',
      '@radix-ui/react-dropdown-menu',
      '@radix-ui/react-select',
    ],
  },
  serverExternalPackages: ['puppeteer-core', '@sparticuz/chromium-min'],
  turbopack: {
    root: process.cwd(),
  },
};

export default nextConfig;
