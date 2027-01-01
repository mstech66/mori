import type { Config } from "tailwindcss";

const INTER_FONT_STACK = [
  "var(--font-inter)",
  "'Inter'",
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
          light: "#f9f8f5",
          dark: "#161513",
        },
      },
      fontFamily: {
        sans: INTER_FONT_STACK,
        display: INTER_FONT_STACK,
        content: INTER_FONT_STACK,
        "google-sans": ["'Google Sans'", ...INTER_FONT_STACK],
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
