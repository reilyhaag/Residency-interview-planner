"use client";

import { Button } from "@/components/ui/button";

/** Opens the helper and sends it a first message. The helper listens for this event (Assistant.tsx). */
export const ASK_EVENT = "assistant:ask";

export function AskButton({ prompt, children, size = "default", className }: { prompt: string; children: React.ReactNode; size?: "default" | "sm" | "lg"; className?: string }) {
  return (
    <Button type="button" size={size} className={className} onClick={() => window.dispatchEvent(new CustomEvent(ASK_EVENT, { detail: prompt }))}>
      {children}
    </Button>
  );
}
