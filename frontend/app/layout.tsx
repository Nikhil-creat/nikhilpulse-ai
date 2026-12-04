import type { Metadata, Viewport } from "next";
import "./globals.css";
import Shell from "@/components/Shell";

export const metadata: Metadata = { title: "NikhilPulse AI", description: "Privacy-first screen time and ocular ergonomics", manifest: "/manifest.json" };
export const viewport: Viewport = { themeColor: "#05080f" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body className="flex flex-col"><Shell>{children}</Shell></body></html>;
}
