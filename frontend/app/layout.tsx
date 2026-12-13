import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ApiSessionBoundary } from "@/components/ApiSessionBoundary";
import { NotificationProvider } from "@/components/NotificationProvider";
import { SiteSettingsProvider } from "@/components/SiteSettingsContext";
import { DeferredAppTools } from "@/components/DeferredAppTools";
import { NavigationFeedback } from "@/components/NavigationFeedback";
import { ToastProvider } from "@/components/ToastProvider";
import { PersistentAppFrame } from "@/components/PersistentAppFrame";
import { FeedbackToastProvider } from "@/components/FeedbackToastProvider";
import "./fonts.css";
import "./globals.css";
import "./portal.css";
import "./communication.css";
import "./overlays.css";
import "./notifications.css";
import "./design-system.css";
import "./shell-scroll.css";
import "./state-feedback.css";
import "./account-menu.css";
import "./home-overrides.css";
import "./unified-header.css";
import "./geometry.css";
import "./inline-alert.css";
import "./chat-thread.css";
import "./form-errors.css";

export const metadata: Metadata = {
  title: { default: "CareerHub", template: "%s — CareerHub" },
  description: "Nền tảng tuyển dụng kết nối ứng viên và doanh nghiệp.",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="vi">
      <head>
        <link rel="preload" href="/fonts/inter-12.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
        <link rel="preload" href="/fonts/inter-10.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
        <link rel="preload" href="/fonts/be-vietnam-pro-5.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
        <link rel="preload" href="/fonts/be-vietnam-pro-3.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
        <link rel="preload" href="/fonts/be-vietnam-pro-0.woff2" as="font" type="font/woff2" crossOrigin="anonymous" />
      </head>
      <body>
        <SiteSettingsProvider>
          <FeedbackToastProvider><ToastProvider><NotificationProvider>
            <ApiSessionBoundary>
              <NavigationFeedback>
                <PersistentAppFrame>{children}</PersistentAppFrame>
                <DeferredAppTools />
              </NavigationFeedback>
            </ApiSessionBoundary>
          </NotificationProvider></ToastProvider></FeedbackToastProvider>
        </SiteSettingsProvider>
      </body>
    </html>
  );
}
