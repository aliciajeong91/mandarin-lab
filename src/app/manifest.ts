import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Mandarin Lab",
    short_name: "Mandarin Lab",
    description: "내 자료로 배우는 맞춤형 중국어 학습",
    start_url: "/",
    display: "standalone",
    background_color: "#fbf8f6",
    theme_color: "#b4636f",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
  };
}
