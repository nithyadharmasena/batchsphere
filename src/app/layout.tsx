import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import { Toaster } from "sonner";
import { ThemeProvider } from "@/components/theme-provider";
import { SuccessFeedbackProvider } from "@/components/ui/success-feedback";
import { getAppBranding, getThemeSettings } from "@/lib/settings";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono" });

export async function generateMetadata(): Promise<Metadata> {
  const branding = await getAppBranding();
  return {
    title: `${branding.appName} — ${branding.tagline}`,
    description:
      "Unified single-batch student coordination platform for directory management, academics, GPA, department selection, events, and governance.",
  };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const [branding, themeSettings] = await Promise.all([
    getAppBranding(),
    getThemeSettings(),
  ]);

  return (
    <html
      lang="en"
      data-theme={themeSettings.themePalette}
      suppressHydrationWarning
      className={`${inter.variable} ${mono.variable}`}
    >
      <body className="min-h-screen font-sans">
        <ThemeProvider
          attribute="class"
          defaultTheme={branding.defaultTheme}
          defaultThemePalette={themeSettings.themePalette}
          enabledThemes={themeSettings.enabledThemes}
          studentEnabledThemes={themeSettings.studentEnabledThemes}
          enableSystem
          disableTransitionOnChange
        >
          {children}
          <SuccessFeedbackProvider />
          <Toaster richColors position="bottom-right" />
        </ThemeProvider>
      </body>
    </html>
  );
}
