/** @type {import('next').NextConfig} */
const nextConfig = {
  serverExternalPackages: ['pg'],
  // /presentation serves the PDF directly, so the browser opens it in its
  // own PDF viewer (fullscreen / presentation mode) with no page around it.
  async rewrites() {
    return [
      {
        source: '/presentation',
        destination: '/presentation.pdf',
      },
    ];
  },
};

export default nextConfig;
