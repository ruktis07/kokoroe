/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Prisma をバンドルせず外部パッケージとして扱う（Vercel デプロイで推奨）
  experimental: {
    serverComponentsExternalPackages: ['@prisma/client', 'prisma', 'pdfkit'],
  },
}

module.exports = nextConfig
