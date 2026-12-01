"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import {
  House, FolderOpen, MessagesSquare, Headphones, Mic, AudioLines, Car, BookOpen, Languages, Layers, BarChart3, Settings, PanelLeftClose, PanelLeftOpen, Menu, X,
} from "lucide-react";
import { cx, ToastProvider } from "./ui";
import { ShowProvider } from "./zh";

export const NAV = [
  { href: "/", icon: House, ko: "홈", en: "Home" },
  { href: "/materials", icon: FolderOpen, ko: "내 자료", en: "My Materials" },
  { href: "/conversation", icon: MessagesSquare, ko: "AI 회화", en: "AI Conversation" },
  { href: "/listening", icon: Headphones, ko: "듣기", en: "Listening" },
  { href: "/speaking", icon: Mic, ko: "말하기·발음", en: "Speaking & Pronunciation" },
  { href: "/audio", icon: AudioLines, ko: "오디오 스튜디오", en: "Audio Studio" },
  { href: "/driving", icon: Car, ko: "드라이빙 모드", en: "Driving Mode" },
  { href: "/vocabulary", icon: BookOpen, ko: "단어장", en: "Vocabulary" },
  { href: "/grammar", icon: Languages, ko: "문법·표현", en: "Grammar & Expressions" },
  { href: "/review", icon: Layers, ko: "스마트 복습", en: "Smart Review" },
  { href: "/history", icon: BarChart3, ko: "학습 기록", en: "Learning History" },
  { href: "/settings", icon: Settings, ko: "설정", en: "Settings" },
];
const MOBILE = ["/", "/review", "/conversation", "/driving"];

export function useUiLang(): "ko" | "en" {
  const [l, setL] = useState<"ko" | "en">("ko");
  useEffect(() => {
    try {
      if (localStorage.getItem("ml-lang") === "en") setL("en");
    } catch {}
  }, []);
  return l;
}

export default function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const lang = useUiLang();
  const [collapsed, setCollapsed] = useState(false);
  const [menu, setMenu] = useState(false);
  useEffect(() => {
    try {
      setCollapsed(localStorage.getItem("ml-collapsed") === "1");
    } catch {}
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, []);
  useEffect(() => setMenu(false), [path]);
  const active = (href: string) => (href === "/" ? path === "/" : path.startsWith(href));
  const bare = path === "/login";
  if (bare) return <ToastProvider>{children}</ToastProvider>;

  return (
    <ToastProvider>
      <ShowProvider>
        <div className="flex min-h-dvh">
          {/* Desktop sidebar */}
          <aside className={cx("sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-line bg-[#fdfbfa] transition-[width] lg:flex", collapsed ? "w-[68px]" : "w-60")}>
            <div className="flex h-14 items-center justify-between px-4">
              {!collapsed && (
                <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight">
                  <span className="zh flex size-7 items-center justify-center rounded-lg bg-rose text-[15px] text-white">学</span>
                  Mandarin Lab
                </Link>
              )}
              <button
                onClick={() => {
                  setCollapsed(!collapsed);
                  try {
                    localStorage.setItem("ml-collapsed", collapsed ? "0" : "1");
                  } catch {}
                }}
                className="rounded-lg p-1.5 text-muted hover:bg-blush-2"
                aria-label={collapsed ? "사이드바 펼치기" : "사이드바 접기"}
              >
                {collapsed ? <PanelLeftOpen className="size-5" /> : <PanelLeftClose className="size-5" />}
              </button>
            </div>
            <nav className="flex-1 space-y-0.5 overflow-y-auto px-2 pb-4" aria-label="주 메뉴">
              {NAV.map((n) => (
                <Link
                  key={n.href}
                  href={n.href}
                  title={collapsed ? n[lang] : undefined}
                  aria-current={active(n.href) ? "page" : undefined}
                  className={cx(
                    "flex h-10 items-center gap-3 rounded-xl px-3 text-[14px]",
                    active(n.href) ? "bg-blush font-medium text-rose-dark" : "text-[#5f5659] hover:bg-blush-2 hover:text-ink",
                    collapsed && "justify-center px-0"
                  )}
                >
                  <n.icon className="size-[18px] shrink-0" strokeWidth={1.8} />
                  {!collapsed && n[lang]}
                </Link>
              ))}
            </nav>
          </aside>

          <main className="min-w-0 flex-1 pb-28 lg:pb-10">
            <div className="mx-auto w-full max-w-5xl px-4 pt-5 sm:px-6 lg:pt-8">{children}</div>
          </main>
        </div>

        {/* Mobile bottom navigation (one-handed) */}
        <nav className="safe-bottom fixed inset-x-0 bottom-0 z-40 border-t border-line bg-surface/95 backdrop-blur lg:hidden" aria-label="하단 메뉴">
          <div className="grid h-16 grid-cols-5">
            {NAV.filter((n) => MOBILE.includes(n.href)).map((n) => (
              <Link key={n.href} href={n.href} aria-current={active(n.href) ? "page" : undefined} className={cx("flex flex-col items-center justify-center gap-0.5 text-[11px]", active(n.href) ? "text-rose-dark" : "text-muted")}>
                <n.icon className="size-[22px]" strokeWidth={1.8} />
                {n[lang].replace(" 모드", "")}
              </Link>
            ))}
            <button onClick={() => setMenu(true)} className="flex flex-col items-center justify-center gap-0.5 text-[11px] text-muted" aria-label="전체 메뉴">
              <Menu className="size-[22px]" strokeWidth={1.8} />
              {lang === "en" ? "More" : "메뉴"}
            </button>
          </div>
        </nav>
        {menu && (
          <div className="fixed inset-0 z-50 bg-black/25 lg:hidden" onClick={() => setMenu(false)}>
            <div className="safe-bottom absolute inset-x-0 bottom-0 rounded-t-3xl bg-surface p-4" onClick={(e) => e.stopPropagation()}>
              <div className="mb-2 flex items-center justify-between px-1">
                <span className="font-semibold">Mandarin Lab</span>
                <button onClick={() => setMenu(false)} className="rounded-lg p-1.5 text-muted" aria-label="닫기">
                  <X className="size-5" />
                </button>
              </div>
              <div className="grid grid-cols-3 gap-2 pb-2">
                {NAV.map((n) => (
                  <Link key={n.href} href={n.href} className={cx("flex flex-col items-center gap-1 rounded-2xl px-2 py-3 text-center text-[12.5px]", active(n.href) ? "bg-blush text-rose-dark" : "bg-[#f8f4f2] text-ink")}>
                    <n.icon className="size-5" strokeWidth={1.8} />
                    {n[lang]}
                  </Link>
                ))}
              </div>
            </div>
          </div>
        )}
      </ShowProvider>
    </ToastProvider>
  );
}
