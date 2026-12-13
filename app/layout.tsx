import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Sidebar from "@/components/Sidebar";
import "./globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Cargo Control Tower",
  description: "Prototypes of six AI use cases for an air cargo terminal (synthetic sample data).",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

/**
 * Root layout: sidebar + main column. The "Synthetic sample data" banner lives
 * here so every page carries it automatically.
 */
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="min-h-full font-sans">
        <div className="flex min-h-screen flex-col lg:flex-row">
          <Sidebar />
          <div className="flex min-w-0 flex-1 flex-col">
            <div
              role="note"
              className="border-b border-amber/30 bg-amber-soft px-4 py-1.5 text-center text-xs font-medium text-ink"
            >
              Synthetic sample data. Generated with a fixed seed for demonstration; not real terminal figures.
            </div>
            <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-8">{children}</main>
          </div>
        </div>
      </body>
    </html>
  );
}
