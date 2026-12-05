import type { NextConfig } from "next";
import path from "node:path";

const config: NextConfig = {
  outputFileTracingRoot: path.join(__dirname, ".."),
  outputFileTracingIncludes: { "/**": ["../lib/**/*", "../keeper/**/*", "../proof/team-wallets.json", "../proof/hidden-vaults.json", "../proof/tx-cache.json", "../proof/snapshot.json", "../.keeper/memo-cache.json", "../node_modules/**/*"] },
  turbopack: {
    root: path.join(__dirname, ".."),
    resolveAlias: { fs: { browser: "./lib/empty.ts" }, path: { browser: "./lib/empty.ts" }, os: { browser: "./lib/empty.ts" } },
  },
  serverExternalPackages: ["@pm-amm/sdk", "@anchor-lang/core", "@solana/web3.js", "@solana/spl-token"],
};
export default config;
