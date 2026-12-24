import type { Metadata, Viewport } from "next";
import { Geist, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import AppProviders from "@/providers/AppProviders";

const geist = Geist({
  subsets: ["latin"],
  variable: "--font-geist",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

const IOS_SPLASH_SPECS = [
  { width: 440, height: 956, dpr: 3, name: "440x956-3x" }, // iPhone 16 Pro Max / 17 Pro Max
  { width: 402, height: 874, dpr: 3, name: "402x874-3x" }, // iPhone 16 Pro / 17 / 17 Pro
  { width: 430, height: 932, dpr: 3, name: "430x932-3x" }, // iPhone 14 PM / 15 Plus / 15 PM / 16 Plus
  { width: 393, height: 852, dpr: 3, name: "393x852-3x" }, // iPhone 14 Pro / 15 / 15 Pro / 16
  { width: 428, height: 926, dpr: 3, name: "428x926-3x" }, // iPhone 12 PM / 13 PM / 14 Plus
  { width: 390, height: 844, dpr: 3, name: "390x844-3x" }, // iPhone 12 / 12 Pro / 13 / 13 Pro / 14
  { width: 375, height: 812, dpr: 3, name: "375x812-3x" }, // iPhone X / XS / 11 Pro / 12 mini / 13 mini
  { width: 414, height: 896, dpr: 3, name: "414x896-3x" }, // iPhone XS Max / 11 Pro Max
  { width: 414, height: 896, dpr: 2, name: "414x896-2x" }, // iPhone XR / 11
  { width: 375, height: 667, dpr: 2, name: "375x667-2x" }, // iPhone SE (2nd/3rd) / 8
];

const IOS_STARTUP_IMAGES = IOS_SPLASH_SPECS.flatMap(
  ({ width, height, dpr, name }) => {
    const baseMedia = `(device-width: ${width}px) and (device-height: ${height}px) and (-webkit-device-pixel-ratio: ${dpr}) and (orientation: portrait)`;
    return [
      {
        url: `/splash/apple-splash-${name}-light.png`,
        media: `${baseMedia} and (prefers-color-scheme: light)`,
      },
      {
        url: `/splash/apple-splash-${name}-dark.png`,
        media: `${baseMedia} and (prefers-color-scheme: dark)`,
      },
    ];
  }
);

export const metadata: Metadata = {
  title: "mori.",
  description: "mori. - Notes application built with Next.js and Tailwind CSS",
  manifest: "/manifest.json",
  formatDetection: {
    telephone: false,
  },
  appleWebApp: {
    capable: true,
    title: "mori.",
    statusBarStyle: "black-translucent",
    startupImage: IOS_STARTUP_IMAGES,
  },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/logo192.png", type: "image/png", sizes: "192x192" },
      { url: "/logo512.png", type: "image/png", sizes: "512x512" },
    ],
    apple: [
      { url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f4f3ef" },
    { media: "(prefers-color-scheme: dark)", color: "#141615" },
  ],
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      className={`${geist.variable} ${jetbrainsMono.variable}`}
      suppressHydrationWarning
    >
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: `
              (function() {
                try {
                  var mode = localStorage.getItem('mori-theme-mode') || 'system';
                  var isDark = mode === 'dark' || (mode === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
                  if (isDark) {
                    document.documentElement.classList.add('dark');
                  } else {
                    document.documentElement.classList.remove('dark');
                  }
                  var color = isDark ? '#141615' : '#f4f3ef';
                  var metas = document.querySelectorAll('meta[name="theme-color"]');
                  for (var i = 0; i < metas.length; i++) {
                    metas[i].setAttribute('content', color);
                  }
                } catch (e) {}
              })();
            `,
          }}
        />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link
          rel="preconnect"
          href="https://fonts.gstatic.com"
          crossOrigin="anonymous"
        />
        {/* Load Google Sans asynchronously so external CSS never blocks first paint */}
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Google+Sans:ital,opsz,wght@0,17..18,400..700;1,17..18,400..700&display=swap"
          media="print"
          id="mori-google-sans"
        />
        <script
          dangerouslySetInnerHTML={{
            __html: `
              (function() {
                var l = document.getElementById('mori-google-sans');
                if (l) {
                  if (l.sheet) { l.media = 'all'; }
                  else { l.addEventListener('load', function() { l.media = 'all'; }, { once: true }); }
                }
              })();
            `,
          }}
        />
      </head>
      <body className="min-h-screen antialiased" suppressHydrationWarning>
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
