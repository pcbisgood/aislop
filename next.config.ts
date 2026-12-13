import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Component source files are served from the filesystem adapter, never bundled.
  outputFileTracingIncludes: {},
  poweredByHeader: false,
  reactStrictMode: true,
  experimental: {
    serverActions: { bodySizeLimit: "12mb" },
  },
  async headers() {
    return [
      {
        // No X-Frame-Options here: component previews must be embeddable inside
        // the sandbox frame and its headless capture page. The sandbox itself is
        // restricted by CSP, and the admin UI below refuses to be framed at all.
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
        ],
      },
      {
        source: "/admin/:path*",
        headers: [{ key: "Content-Security-Policy", value: "frame-ancestors 'none'" }],
      },
    ];
  },
};

export default nextConfig;
