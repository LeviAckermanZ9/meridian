import type { NextConfig } from "next";

const dev = process.env.NODE_ENV !== "production";

const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src 'self' blob: data:${dev ? " ws:" : ""}`,
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000" },
];

const nextConfig: NextConfig = {
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  agentRules: false,
  experimental: { agentUpgrade: false },
  poweredByHeader: false,
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // satellite.js references Node builtins from its unused WASM runtime.
  webpack: (config, { isServer }) => {
    if (!isServer) {
      config.plugins.push({
        apply(compiler: {
          hooks: {
            normalModuleFactory: {
              tap: (
                name: string,
                fn: (nmf: {
                  hooks: {
                    beforeResolve: {
                      tap: (
                        name: string,
                        fn: (data: { request?: string }) => void,
                      ) => void;
                    };
                  };
                }) => void,
              ) => void;
            };
          };
        }) {
          compiler.hooks.normalModuleFactory.tap(
            "satellite-node-scheme",
            (nmf) => {
              nmf.hooks.beforeResolve.tap("satellite-node-scheme", (data) => {
                if (data.request?.startsWith("node:")) {
                  data.request = data.request.slice("node:".length);
                }
              });
            },
          );
        },
      });
      config.resolve.fallback = {
        ...config.resolve.fallback,
        module: false,
        worker_threads: false,
        fs: false,
        path: false,
        url: false,
      };
    }
    return config;
  },
};

export default nextConfig;
