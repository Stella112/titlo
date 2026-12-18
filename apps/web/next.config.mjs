/** @type {import('next').NextConfig} */
const isolated = [
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  { key: "Cross-Origin-Embedder-Policy", value: "require-corp" },
];
export default {
  output: "standalone",
  transpilePackages: ["@titlo/core", "@titlo/ckb"],
  poweredByHeader: false,
  experimental: { proxyTimeout: 180_000 }, // local rewrites only: some API calls wait for a CKB block
  // Local testing only: Caddy does this routing on the server.
  async rewrites() { return process.env.NODE_ENV === "development" ? [{ source: "/api/:path*", destination: "http://127.0.0.1:8840/api/:path*" }] : []; },
  async headers() {
    return [
      // fiber-js needs SharedArrayBuffer -> cross-origin isolation on the pay page only.
      // (JoyID uses popups, which COOP same-origin would break, so the contract page stays non-isolated.)
      { source: "/a/:id/pay", headers: isolated },
      { source: "/fiber/:path*", headers: [{ key: "Cross-Origin-Resource-Policy", value: "same-origin" }, { key: "Cache-Control", value: "public, max-age=31536000, immutable" }] },
    ];
  },
};
