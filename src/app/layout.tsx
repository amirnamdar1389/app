import type { Metadata, Viewport } from 'next';
import '@fontsource-variable/vazirmatn';
import '@fontsource-variable/inter';
import './globals.css';

export const metadata: Metadata = {
  title: 'زیرا چت | گفت‌وگو بدون مرز',
  description: 'پیام‌رسان فارسی زیرا چت؛ گفت‌وگو، گروه‌ها، کانال‌ها و تماس صوتی و تصویری در یک فضای زیبا.',
  applicationName: 'Zirra Chat',
  icons: { icon: '/logo.svg', apple: '/logo.png' },
  manifest: '/manifest.webmanifest',
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#1688ed' };

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="fa" dir="rtl"><body>{children}</body></html>;
}
