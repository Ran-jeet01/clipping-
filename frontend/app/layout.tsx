import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AutoClip AI — Viral Short-Form Video Studio",
  description: "Transform long-form YouTube videos into high-retention 9:16 vertical shorts with smart face reframing and dynamic karaoke subtitles.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full antialiased font-sans">
      <body className="min-h-full flex flex-col bg-[#EAF8FA] text-slate-800 antialiased selection:bg-brand-500 selection:text-white">
        {children}
      </body>
    </html>
  );
}
