import './globals.css';

export const metadata = {
  title: 'زیرا چت | ZiraChat — پیام‌رسان',
  description: 'زیرا چت: پیام‌رسان سریع و امن با چت، گروه، کانال، تماس صوتی و تصویری، استوری و بات. ZiraChat messenger.',
  manifest: '/manifest.webmanifest',
  icons: {
    icon: '/icons/zirachats-192.png',
    apple: '/icons/zirachats-192.png',
  },
};

export const viewport = {
  themeColor: '#6d5cff',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default function RootLayout({ children }) {
  return (
    <html lang="fa" dir="rtl" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Vazirmatn:wght@400;500;600;700;800;900&display=swap"
          rel="stylesheet"
        />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="default" />
      </head>
      <body>{children}</body>
    </html>
  );
}
