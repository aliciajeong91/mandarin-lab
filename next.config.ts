import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // node:sqlite & ffmpeg run only on the server; keep heavy parsers external.
  serverExternalPackages: ["unpdf", "mammoth", "jszip"],
  experimental: { serverActions: { bodySizeLimit: "50mb" } },
};
export default nextConfig;
