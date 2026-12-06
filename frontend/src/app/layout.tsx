import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Kiro OrderDesk — Agentic WhatsApp Distributor Copilot",
  description:
    "Infer-a-Thon Track 1: Multilingual B2B WhatsApp Order Desk powered by SIE, Gemini Decision 1 & Baileys",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#f6f6f4] text-zinc-900 antialiased">
        {children}
      </body>
    </html>
  );
}
