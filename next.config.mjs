/** @type {import('next').NextConfig} */
const nextConfig = {
  // node:sqlite is a Node builtin — keep it external so Next never tries to bundle it.
  serverExternalPackages: ['node:sqlite'],
  experimental: {
    serverActions: { allowedOrigins: ['*.e2b.app'] },
  },
};
export default nextConfig;
