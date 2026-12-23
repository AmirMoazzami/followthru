import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: {
    default: "FollowThru: deposit money, reach your goal, get it back",
    template: "%s · FollowThru",
  },
  description:
    "Put money on your goal. Follow through and get every cent back. Slack off or quit and it goes to cancer research.",
  applicationName: "FollowThru",
  appleWebApp: { capable: true, title: "FollowThru", statusBarStyle: "black-translucent" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: "#0a0a0b",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`dark ${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <TooltipProvider>{children}</TooltipProvider>
        {/* Below the 3.5rem header, so a reminder never covers its buttons. */}
        <Toaster
          theme="dark"
          position="top-center"
          richColors
          closeButton
          offset={{ top: "calc(env(safe-area-inset-top) + 4.25rem)" }}
          mobileOffset={{ top: "calc(env(safe-area-inset-top) + 4.25rem)" }}
        />
      </body>
    </html>
  );
}
