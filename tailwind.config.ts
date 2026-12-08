import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: ["class"],
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          "var(--font-inter)",
          "Noto Sans Sinhala",
          "Nirmala UI",
          "Iskoola Pota",
          "Noto Sans Tamil",
          "Latha",
          "system-ui",
          "sans-serif",
        ],
        mono: [
          "var(--font-mono)",
          "SFMono-Regular",
          "Consolas",
          "Liberation Mono",
          "monospace",
        ],
      },
      fontSize: {
        "2xl": [
          "var(--type-page-title)",
          { lineHeight: "var(--line-page-title)", letterSpacing: "-0.025em" },
        ],
        "3xl": [
          "var(--type-page-title-lg)",
          { lineHeight: "var(--line-page-title-lg)", letterSpacing: "-0.025em" },
        ],
        "section-title": [
          "var(--type-section-title)",
          { lineHeight: "var(--line-section-title)" },
        ],
        "card-title": [
          "var(--type-card-title)",
          { lineHeight: "var(--line-card-title)" },
        ],
        "body-copy": ["var(--type-body)", { lineHeight: "var(--line-body)" }],
        "data-copy": ["var(--type-data)", { lineHeight: "var(--line-data)" }],
        "secondary-copy": [
          "var(--type-secondary)",
          { lineHeight: "var(--line-secondary)" },
        ],
        "form-label": ["var(--type-label)", { lineHeight: "var(--line-label)" }],
      },
      colors: {
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: {
          DEFAULT: "hsl(var(--primary))",
          foreground: "hsl(var(--primary-foreground))",
        },
        secondary: {
          DEFAULT: "hsl(var(--secondary))",
          foreground: "hsl(var(--secondary-foreground))",
        },
        destructive: {
          DEFAULT: "hsl(var(--destructive))",
          foreground: "hsl(var(--destructive-foreground))",
          button: "hsl(var(--destructive-button))",
          "button-hover": "hsl(var(--destructive-button-hover))",
        },
        muted: {
          DEFAULT: "hsl(var(--muted))",
          foreground: "hsl(var(--muted-foreground))",
        },
        placeholder: "hsl(var(--placeholder-foreground))",
        accent: {
          DEFAULT: "hsl(var(--accent))",
          foreground: "hsl(var(--accent-foreground))",
        },
        popover: {
          DEFAULT: "hsl(var(--popover))",
          foreground: "hsl(var(--popover-foreground))",
        },
        card: {
          DEFAULT: "hsl(var(--card))",
          foreground: "hsl(var(--card-foreground))",
        },
        aurora: {
          violet: "hsl(var(--aurora-violet))",
          blue: "hsl(var(--aurora-blue))",
          cyan: "hsl(var(--aurora-cyan))",
          text: {
            violet: "hsl(var(--aurora-violet-text))",
            blue: "hsl(var(--aurora-blue-text))",
            cyan: "hsl(var(--aurora-cyan-text))",
          },
        },
      },
      textColor: {
        destructive: "hsl(var(--destructive-text))",
      },
      borderRadius: {
        lg: "var(--radius)",
        md: "calc(var(--radius) - 2px)",
        sm: "calc(var(--radius) - 4px)",
      },
      boxShadow: {
        glass: "var(--shadow-glass)",
        elevated: "var(--shadow-elevated)",
      },
    },
  },
  plugins: [require("tailwindcss-animate")],
};

export default config;
