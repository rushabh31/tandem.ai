import { RootProvider } from 'fumadocs-ui/provider/next';
import './global.css';
import { Inter, JetBrains_Mono } from 'next/font/google';
import type { Metadata } from 'next';
import { appName } from '@/lib/shared';

const inter = Inter({ subsets: ['latin'], variable: '--font-inter' });
const jetbrains = JetBrains_Mono({ subsets: ['latin'], variable: '--font-jetbrains' });

export const metadata: Metadata = {
  title: { template: `%s · ${appName} Docs`, default: `${appName} Docs` },
  description: 'Documentation for Tandem, the self-hosted household task app for two.',
};

export default function Layout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en" className={`${inter.variable} ${jetbrains.variable} font-sans`} suppressHydrationWarning>
      <body className="flex flex-col min-h-screen">
        {/* Follows the device theme, as the app does */}
        <RootProvider
          theme={{ defaultTheme: 'system', enableSystem: true }}
          search={{ options: { type: 'static', api: `${process.env.NEXT_PUBLIC_BASE_PATH ?? ''}/api/search` } }}
        >{children}</RootProvider>
      </body>
    </html>
  );
}
