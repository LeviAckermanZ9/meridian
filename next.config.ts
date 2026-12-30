import type { NextConfig } from "next";

const nextConfig: NextConfig = {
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
