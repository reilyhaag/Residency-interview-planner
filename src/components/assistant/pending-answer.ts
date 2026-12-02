"use client";

import { useEffect, useRef } from "react";

/**
 * While a card is waiting for him (a choice or a confirm card), the agent run stays open, so a typed
 * message can't start a new run. The waiting card registers here; typed text answers it instead.
 */
let current: ((text: string) => void) | null = null;

export function answerPendingCard(text: string): boolean {
  const answer = current;
  if (!answer) return false;
  current = null;
  answer(text);
  return true;
}

export function usePendingAnswer(active: boolean, answer: (text: string) => void) {
  const ref = useRef(answer);
  ref.current = answer;
  useEffect(() => {
    if (!active) return;
    const fn = (text: string) => ref.current(text);
    current = fn;
    return () => {
      if (current === fn) current = null;
    };
  }, [active]);
}
