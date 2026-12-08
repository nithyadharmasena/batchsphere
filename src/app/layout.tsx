import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import { Toaster } from "sonner";
import { ThemeProvider } from "@/components/theme-provider";
import { SuccessFeedbackProvider } from "@/components/ui/success-feedback";
import { getAppBranding, getThemeSettings } from "@/lib/settings";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono", display: "swap" });

export const dynamic = "force-dynamic";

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

  const themeBootstrapScript = `(function(){try{var p=window.location.pathname||"";var m=p.indexOf("/admin")===0?"admin":"portal";var def=${JSON.stringify(themeSettings.themePalette)};var admin=${JSON.stringify(themeSettings.enabledThemes)};var student=${JSON.stringify(themeSettings.studentEnabledThemes)};var allowed=m==="admin"?admin:(student.length>0?student:[def]);var stored=localStorage.getItem("batchsphere-theme-palette");var userFlag=localStorage.getItem("batchsphere-theme-user-selected");var lastDef=localStorage.getItem("batchsphere-theme-admin-default");var clamp=function(c){if(c&&allowed.indexOf(c)!==-1)return c;if(allowed.indexOf(def)!==-1)return def;return allowed[0]||def;};var resolved=(userFlag==="1"&&lastDef===def&&allowed.length>1)?clamp(stored):clamp(def);document.documentElement.dataset.theme=resolved;}catch(e){}})();`;

  return (
    <html
      lang="en"
      data-theme={themeSettings.themePalette}
      suppressHydrationWarning
      className={`${inter.variable} ${mono.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeBootstrapScript }} />
      </head>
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
          <Toaster richColors position="bottom-right" className="font-sans" />
        </ThemeProvider>
      </body>
    </html>
  );
}
