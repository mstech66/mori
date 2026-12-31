import type { Config } from "tailwindcss";

const GEIST_FONT_STACK = [
  "var(--font-geist)",
  "'Geist'",
  "system-ui",
  "-apple-system",
  "BlinkMacSystemFont",
  "Segoe UI",
  "Roboto",
  "sans-serif",
];

const config: Config = {
  darkMode: "class",
  future: {
    hoverOnlyWhenSupported: true,
  },
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        canvas: {
          light: "#f4f3ef",
          dark: "#141615",
        },
      },
      fontFamily: {
        sans: GEIST_FONT_STACK,
        display: GEIST_FONT_STACK,
        content: GEIST_FONT_STACK,
        "google-sans": ["'Google Sans'", ...GEIST_FONT_STACK],
        newsreader: ["var(--font-newsreader)", "'Newsreader'", "Georgia", "serif"],
        mono: [
          "var(--font-jetbrains-mono)",
          "'JetBrains Mono'",
          "ui-monospace",
          "SFMono-Regular",
          "Menlo",
          "Monaco",
          "Consolas",
          '"Liberation Mono"',
          '"Courier New"',
          "monospace",
        ],
      },
    },
  },
  plugins: [],
};

export default config;
