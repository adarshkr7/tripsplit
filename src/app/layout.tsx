import type { Metadata, Viewport } from 'next';
import { DM_Sans, JetBrains_Mono, Plus_Jakarta_Sans } from 'next/font/google';
import './globals.css';

const dmSans = DM_Sans({
  variable: '--font-display',
  subsets: ['latin'],
  weight: ['500', '600', '700'],
});

const plusJakartaSans = Plus_Jakarta_Sans({
  variable: '--font-body',
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
});

const jetbrainsMono = JetBrains_Mono({
  variable: '--font-mono',
  subsets: ['latin'],
  weight: ['400', '500', '600'],
});

export const metadata: Metadata = {
  title: 'TripSplit — Collaborative Multi-Stop Trip Planner & Smart Settlement',
  description:
    'Plan multi-stop routes together, track shared expenses with late-joiner logic, and settle cleanly with provably minimal transfers.',
  manifest: '/manifest.json',
};

export const viewport: Viewport = {
  themeColor: '#161618',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body
        className={`${dmSans.variable} ${plusJakartaSans.variable} ${jetbrainsMono.variable} min-h-screen bg-[#161618] text-white antialiased`}
      >
        {children}
      </body>
    </html>
  );
}
