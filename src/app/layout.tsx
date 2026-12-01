import type { Metadata, Viewport } from "next";
import "./globals.css";
import Shell from "@/components/Shell";

export const metadata: Metadata = {
  title: "Mandarin Lab",
  description: "내 자료로 배우는 맞춤형 중국어 학습",
  appleWebApp: { capable: true, title: "Mandarin Lab", statusBarStyle: "default" },
};
export const viewport: Viewport = { themeColor: "#fbf8f6", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <body>
        <Shell>{children}</Shell>
      </body>
    </html>
  );
}
