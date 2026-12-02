import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // node:sqlite & ffmpeg run only on the server; keep heavy parsers external.
  serverExternalPackages: ["unpdf", "mammoth", "jszip"],
  experimental: { serverActions: { bodySizeLimit: "50mb" } },
  // Let `npm run dev` work when opened from an iPhone via Tailscale (https://<mac>.<tailnet>.ts.net)
  // or the home Wi-Fi IP; otherwise Next.js blocks dev scripts and the page stays blank.
  allowedDevOrigins: ["**.ts.net", "192.168.**", "10.**", "172.**", "*.local"],
};
export default nextConfig;
