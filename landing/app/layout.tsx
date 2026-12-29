import type { Metadata, Viewport } from 'next';
import { JetBrains_Mono, Mona_Sans } from 'next/font/google';
import type { ReactNode } from 'react';
import './globals.css';

const sans = Mona_Sans({ subsets: ['latin'], axes: ['wdth'], variable: '--sans' });
const mono = JetBrains_Mono({ subsets: ['latin'], variable: '--mono' });

const title = 'UnfoldStack: your architecture, unfolded';
const description = 'A VS Code extension that reads your JavaScript or TypeScript project, draws the architecture it finds, and links every component back to the source.';

export const metadata: Metadata = { title, description, openGraph: { title, description, type: 'website' } };
export const viewport: Viewport = { themeColor: '#0E1020' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
