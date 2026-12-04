import type { Metadata, Viewport } from "next";
import "./globals.css";
import Shell from "@/components/Shell";

export const metadata: Metadata = { title: "NikhilPulse AI | Screen Time & Eye Strain Tracker",
  description: "NikhilPulse AI is a privacy-first screen time and eye strain tracker with in-browser computer vision, 20-20-20 break reminders, posture alerts and an AI ergonomics coach.",
  keywords: ["screen time tracker", "eye strain", "20-20-20 rule", "break reminder", "blink rate detection", "posture monitor", "computer vision", "AI ergonomics coach", "digital wellbeing"],
  authors: [{ name: "Nikhil Chary Sriramoju", url: "https://github.com/Nikhil-creat" }],
  openGraph: { title: "NikhilPulse AI", description: "Privacy-first screen time, eye strain and posture companion.", type: "website" },
  manifest: "/manifest.json",
};
export const viewport: Viewport = { themeColor: "#05080f" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en"><body className="flex flex-col"><Shell>{children}</Shell></body></html>;
}
