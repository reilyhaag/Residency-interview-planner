"use client";

import { ThemeProvider as NextThemesProvider } from "next-themes";

/** Light / dark / match-device. Starts on light so nothing changes until someone picks. */
export function ThemeProvider({ children }: { children: React.ReactNode }) {
  return (
    <NextThemesProvider attribute="class" defaultTheme="light" enableSystem disableTransitionOnChange>
      {children}
    </NextThemesProvider>
  );
}
