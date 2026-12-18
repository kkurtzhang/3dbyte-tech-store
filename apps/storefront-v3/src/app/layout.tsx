import { isCommerceReviewIngress } from "@/lib/commerce-preview/review-ingress";
import type { Metadata } from "next";
import Link from "next/link";
import { isPreviewBrowseIngress } from "@/lib/commerce-preview/browse-ingress";
import { Suspense, type ReactNode } from "react";
import { Inter, JetBrains_Mono } from "next/font/google";
import "@/styles/globals.css";
import { cn } from "@/lib/utils";
import { CartProvider } from "@/context/cart-context";
import { SavedItemsProvider } from "@/context/saved-items-context";
import { WishlistProvider } from "@/context/wishlist-context";
import { InventoryAlertProvider } from "@/context/inventory-alert-context";
import { Toaster } from "@/components/ui/toaster";
import { NuqsAdapter } from "nuqs/adapters/next/app";
import { ThemeProvider } from "@/components/providers/theme-provider";
import { AnnouncementBarSlot } from "@/components/layout/announcement-bar-slot";
import { Navbar } from "@/components/layout/navbar";
import { OfflineStatusBanner } from "@/components/layout/offline-status-banner";
import { Footer } from "@/components/layout/footer";
import { isBlogEnabled } from "@/lib/content/blog-visibility";
import { buildRootMetadata } from "@/lib/seo/site-metadata";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-sans",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
});

export const metadata: Metadata = buildRootMetadata();

export default function RootLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  const reviewMode = isCommerceReviewIngress(process.env);
  const browseOnly = isPreviewBrowseIngress(process.env);
  const blogEnabled = isBlogEnabled();

  return (
    <html lang="en" suppressHydrationWarning>
      <body
        className={cn(
          "min-h-screen bg-background font-sans antialiased",
          inter.variable,
          jetbrainsMono.variable
        )}
      >
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
        >
          <NuqsAdapter>
            {browseOnly ? (
              <>
                <header className="border-b">
                  <nav aria-label="Preview navigation" className="container flex gap-6 py-4">
                    <Link href="/">Private commerce preview</Link>
                    <Link href="/shop">Shop</Link>
                    <Link href="/search">Search products</Link>
                  </nav>
                </header>
                {children}
              </>
            ) : (
            <CartProvider reviewMode={reviewMode}>
              <SavedItemsProvider>
                <WishlistProvider enabled={!reviewMode}>
                  <InventoryAlertProvider enabled={!reviewMode}>
                    <div className="relative flex min-h-screen flex-col">
                      <Suspense fallback={null}>
                        <AnnouncementBarSlot />
                      </Suspense>
                      <Navbar blogEnabled={blogEnabled} />
                      <OfflineStatusBanner />
                      <main className="flex-1">{children}</main>
                      <Footer blogEnabled={blogEnabled} />
                    </div>
                    <Toaster />
                  </InventoryAlertProvider>
                </WishlistProvider>
              </SavedItemsProvider>
            </CartProvider>
            )}
          </NuqsAdapter>
        </ThemeProvider>
      </body>
    </html>
  );
}
