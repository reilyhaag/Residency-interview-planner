"use client";

import { safeAppPath } from "@/lib/agent/safe-path";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CopilotKitProvider, useAgent, useAgentContext, useCopilotKit, useFrontendTool, useHumanInTheLoop, useRenderTool, useRenderToolCall } from "@copilotkit/react-core/v2";
import { Check, Loader2, MessageSquarePlus, Plane, Send, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import {
  askChoiceSchema,
  FRONTEND_TOOLS,
  OPEN_PAGE_DESCRIPTION,
  OPEN_PAGE_TOOL,
  openPageSchema,
  proposeEventsSchema,
  proposeFlightSchema,
  confirmFeedbackSchema,
  proposeHomeBaseSchema,
  proposeHotelSchema,
  proposeInterviewsSchema,
  proposeInterviewUpdateSchema,
  proposeTripPlanSchema,
} from "@/lib/agent/frontend-tools";
import { ASK_EVENT } from "./AskButton";
import { EventsCard, FeedbackCard, HomeBaseCard, HotelCard, InterviewsCard, InterviewUpdateCard, TripPlanCard, useCheckedOffers } from "./ProposalCards";
import { HELPER_ERROR_ACTION, HELPER_ERROR_TEXT, helperErrorCode, type HelperErrorCode } from "@/lib/agent/errors";
import { IDLE_RESET_MS } from "@/lib/agent/transcript";
import { pickFlight } from "@/lib/actions";
import { formatDuration, type FlightOffer } from "@/lib/flights/types";
import { fmtDay, fmtTime, money } from "@/lib/format";
import { answerPendingCard, usePendingAnswer } from "./pending-answer";
import { loadConversation } from "./actions";

const THREAD_KEY = "interview-planner.helper-thread";
const read = () => {
  try {
    return localStorage.getItem(THREAD_KEY);
  } catch {
    return null;
  }
};
const store = (id: string) => {
  try {
    localStorage.setItem(THREAD_KEY, id);
  } catch {}
};

const STEP_LABEL: Record<string, string> = {
  get_season: "Read your season",
  get_interview: "Opened an interview",
  search_programs: "Searched programs",
  search_flights: "Searched flights",
  search_hospitals: "Looked up a hospital",
  search_hotels: "Searched hotels",
  ground_options: "Checked airport transfers",
  recommend_cards: "Compared cards",
  web_search: "Searched the web",
  web_fetch: "Read a web page",
  open_page: "Opened a page",
  list_my_feedback: "Checked your earlier feedback",
};

const SUGGESTIONS = [
  "What needs my attention?",
  "Plan my next trip: flights and whether to stay out",
  "I got an interview invite to add",
  "Which credit card should I get?",
];

export function Assistant({ children }: { children: React.ReactNode }) {
  return (
    <CopilotKitProvider runtimeUrl="/api/copilotkit" showDevConsole={false} enableInspector={false}>
      <AssistantInner>{children}</AssistantInner>
    </CopilotKitProvider>
  );
}

type Status = "inProgress" | "executing" | "complete";

function FlightCard({ args, status, respond, result }: { args: Partial<{ leg_key: string; why: string; offer: FlightOffer }>; status: Status; respond?: (r: unknown) => Promise<void>; result?: string }) {
  const [saving, setSaving] = useState(false);
  usePendingAnswer(status === "executing" && !!respond, (text) => void respond?.({ answer: "typed instead", text }));
  const checked = useCheckedOffers(status !== "inProgress" && args.offer?.segments?.length ? [{ legKey: args.leg_key, offer: args.offer }] : []);
  // Show the flight as the search returned it, never the model's copy of it.
  const real = checked?.[0];
  const o = real?.offer ?? args.offer;
  const done = status === "complete";
  let outcome: string | undefined;
  try {
    outcome = result ? (JSON.parse(result) as { answer?: string }).answer : undefined;
  } catch {}
  if (!o?.segments?.length) return <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" aria-hidden /> Getting a flight ready…</p>;
  return (
    <Card size="sm" className={cn(status === "executing" && "ring-2 ring-chart-1/50")}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 font-medium">
          <Plane className="size-4" aria-hidden /> {o.from} → {o.to} · {fmtDay(o.departLocal)}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-1 text-sm">
        <p className="text-base">
          {fmtTime(o.departLocal)} → {fmtTime(o.arriveLocal)}
          {o.arriveLocal.slice(0, 10) !== o.departLocal.slice(0, 10) && ` ${fmtDay(o.arriveLocal)}`} · {real ? money(o.price) : checked ? "not from a search" : "checking fare…"}
        </p>
        <p className="text-muted-foreground">
          {o.airlineName} {o.segments.map((x) => x.flightNumber).join(" + ")} · {o.stops ? `${o.stops} stop` : "nonstop"} · {formatDuration(o.durationMin)}
        </p>
        {args.why && <p>{args.why}</p>}
        {o.provider === "sample" && <p className="text-xs text-status-warning-foreground">Sample fare</p>}
        {checked && !real && <p className="text-xs text-destructive">This flight isn&apos;t from a search, so it can&apos;t be saved.</p>}
        {real?.booked && <p className="text-xs text-muted-foreground">You&apos;ve already booked this leg; picking here won&apos;t replace it.</p>}
      </CardContent>
      <CardFooter className="gap-2">
        {done ? (
          <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
            {outcome === "picked" && <Check className="size-4" aria-hidden />}
            {outcome === "picked" ? "Picked" : "Not picked"}
          </span>
        ) : (
          <>
            <Button
              size="sm"
              disabled={status !== "executing" || saving || !real}
              onClick={async () => {
                if (!args.leg_key) return;
                setSaving(true);
                try {
                  if (await pickFlight(args.leg_key, JSON.stringify(o), true)) await respond?.({ answer: "picked" });
                  else {
                    toast.error("You've already booked a flight for this leg. Change it on the leg's page if you mean to.");
                    await respond?.({ answer: "error", error: "That leg already has a booked flight, so nothing changed. They can replace it on the leg page." });
                  }
                } catch {
                  toast.error("That didn't save.");
                  await respond?.({ answer: "error", error: "save failed" });
                } finally {
                  setSaving(false);
                }
              }}
            >
              {saving && <Loader2 className="animate-spin" aria-hidden />} Pick
            </Button>
            <Button size="sm" variant="outline" disabled={status !== "executing"} onClick={() => respond?.({ answer: "not now" })}>
              Not now
            </Button>
          </>
        )}
      </CardFooter>
    </Card>
  );
}

function ChoiceCard({ args, status, respond, result }: { args: Partial<{ question: string; options: { label: string; detail?: string }[] }>; status: Status; respond?: (r: unknown) => Promise<void>; result?: string }) {
  usePendingAnswer(status === "executing" && !!respond, (text) => void respond?.({ answer: text }));
  let picked: string | undefined;
  try {
    picked = result ? (JSON.parse(result) as { answer?: string }).answer : undefined;
  } catch {}
  return (
    <Card size="sm">
      <CardHeader>
        <CardTitle className="font-medium">{args.question}</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-2">
        {(args.options ?? []).map((o) => (
          <Button key={o.label} variant={picked === o.label ? "default" : "outline"} disabled={status !== "executing"} onClick={() => respond?.({ answer: o.label })} className="h-auto flex-col items-start py-2 text-left whitespace-normal">
            {o.label}
            {o.detail && <span className="font-normal opacity-75">{o.detail}</span>}
          </Button>
        ))}
      </CardContent>
    </Card>
  );
}

function useTools(close: () => void) {
  const router = useRouter();
  useHumanInTheLoop({ name: "propose_flight", description: FRONTEND_TOOLS.propose_flight, parameters: proposeFlightSchema, render: (p) => <FlightCard args={p.args as never} status={p.status} respond={p.respond} result={p.result} /> }, []);
  useHumanInTheLoop({ name: "propose_interviews", description: FRONTEND_TOOLS.propose_interviews, parameters: proposeInterviewsSchema, render: (p) => <InterviewsCard args={p.args} status={p.status} respond={p.respond} result={p.result} /> }, []);
  useHumanInTheLoop({ name: "propose_events", description: FRONTEND_TOOLS.propose_events, parameters: proposeEventsSchema, render: (p) => <EventsCard args={p.args} status={p.status} respond={p.respond} result={p.result} /> }, []);
  useHumanInTheLoop({ name: "propose_interview_update", description: FRONTEND_TOOLS.propose_interview_update, parameters: proposeInterviewUpdateSchema, render: (p) => <InterviewUpdateCard args={p.args} status={p.status} respond={p.respond} result={p.result} /> }, []);
  useHumanInTheLoop({ name: "propose_trip_plan", description: FRONTEND_TOOLS.propose_trip_plan, parameters: proposeTripPlanSchema, render: (p) => <TripPlanCard args={p.args as never} status={p.status} respond={p.respond} result={p.result} /> }, []);
  useHumanInTheLoop({ name: "propose_home_base", description: FRONTEND_TOOLS.propose_home_base, parameters: proposeHomeBaseSchema, render: (p) => <HomeBaseCard args={p.args} status={p.status} respond={p.respond} result={p.result} /> }, []);
  useHumanInTheLoop({ name: "confirm_feedback", description: FRONTEND_TOOLS.confirm_feedback, parameters: confirmFeedbackSchema, render: (p) => <FeedbackCard args={p.args} status={p.status} respond={p.respond} result={p.result} /> }, []);
  useHumanInTheLoop({ name: "propose_hotel", description: FRONTEND_TOOLS.propose_hotel, parameters: proposeHotelSchema, render: (p) => <HotelCard args={p.args as never} status={p.status} respond={p.respond} result={p.result} /> }, []);
  useHumanInTheLoop({ name: "ask_choice", description: FRONTEND_TOOLS.ask_choice, parameters: askChoiceSchema, render: (p) => <ChoiceCard args={p.args} status={p.status} respond={p.respond} result={p.result} /> }, []);
  useFrontendTool(
    {
      name: OPEN_PAGE_TOOL,
      description: OPEN_PAGE_DESCRIPTION,
      parameters: openPageSchema,
      handler: async ({ path }) => {
        const safe = safeAppPath(path, window.location.origin);
        if (!safe) return "Only the app's own pages can be opened.";
        router.push(safe);
        if (window.matchMedia("(max-width: 767px)").matches) close();
        return `Opened ${safe}.`;
      },
    },
    [router, close],
  );
  useRenderTool(
    {
      name: "*",
      render: ({ name, status }: { name: string; status: Status }) => (
        <p className="flex items-center gap-2 text-xs text-muted-foreground">
          {status === "complete" ? <Check className="size-3.5" aria-hidden /> : <Loader2 className="size-3.5 animate-spin" aria-hidden />}
          {STEP_LABEL[name] ?? name}
        </p>
      ),
    },
    [],
  );
}

function AssistantInner({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [threadId, setThreadId] = useState<string | null>(null);
  const [error, setError] = useState<HelperErrorCode | null>(null);
  const { agent, isReady } = useAgent();
  const { copilotkit } = useCopilotKit();
  const renderToolCall = useRenderToolCall();
  const restored = useRef<string | null>(null);
  const lastActive = useRef(Date.now());
  const scroller = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);

  useAgentContext({ description: "Page they are looking at", value: { path } });
  useTools(close);

  useEffect(() => {
    const id = read() ?? crypto.randomUUID();
    store(id);
    setThreadId(id);
  }, []);

  useEffect(() => {
    if (!threadId || !isReady) return;
    agent.threadId = threadId;
    if (restored.current === threadId) return;
    restored.current = threadId;
    loadConversation(threadId)
      .then((r) => {
        if (r.reset) {
          const id = crypto.randomUUID();
          store(id);
          setThreadId(id);
        } else if (r.messages.length && !agent.messages.length) agent.setMessages(r.messages);
      })
      .catch(() => {});
  }, [agent, isReady, threadId]);

  const messages = agent.messages;
  const running = agent.isRunning;
  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
  }, [messages, running, open]);

  useEffect(() => {
    const sub = agent.subscribe({
      onRunErrorEvent: ({ event }) => setError(helperErrorCode({ message: event.message }, navigator.onLine)),
      onRunFailed: ({ error: e }) => setError(helperErrorCode(e as Error & { status?: number }, navigator.onLine)),
    });
    return () => sub.unsubscribe();
  }, [agent]);

  const fresh = useCallback(() => {
    const id = crypto.randomUUID();
    store(id);
    restored.current = id;
    agent.threadId = id;
    agent.setMessages([]);
    setError(null);
    setThreadId(id);
  }, [agent]);

  const send = useCallback(
    async (text: string) => {
      const msg = text.trim();
      if (!msg) return;
      setOpen(true);
      setInput("");
      setError(null);
      if (answerPendingCard(msg)) return;
      if (agent.isRunning) return;
      if (agent.messages.length && Date.now() - lastActive.current > IDLE_RESET_MS) fresh();
      agent.addMessage({ id: crypto.randomUUID(), role: "user", content: msg });
      try {
        await copilotkit.runAgent({ agent });
      } catch (e) {
        setError(helperErrorCode(e as { message?: string; status?: number }, navigator.onLine));
      } finally {
        lastActive.current = Date.now();
      }
    },
    [agent, copilotkit, fresh],
  );

  // "Talk it through with the helper" buttons (AskButton) open the panel and send their message.
  useEffect(() => {
    const onAsk = (e: Event) => void send(String((e as CustomEvent<string>).detail ?? ""));
    window.addEventListener(ASK_EVENT, onAsk);
    return () => window.removeEventListener(ASK_EVENT, onAsk);
  }, [send]);

  const toolMessages = useMemo(() => {
    const map = new Map<string, Extract<(typeof messages)[number], { role: "tool" }>>();
    for (const m of messages) if (m.role === "tool") map.set(m.toolCallId, m);
    return map;
  }, [messages]);

  return (
    <div className={cn("min-w-0 flex-1 transition-[padding]", open && "md:pr-[400px]")}>
      {children}
      {open ? (
        <aside role="dialog" aria-label="Claude" className="fixed inset-0 z-40 flex flex-col bg-background md:inset-auto md:top-0 md:right-0 md:bottom-0 md:w-[400px] md:border-l">
          <div className="flex h-15 shrink-0 items-center gap-3 border-b px-4">
            <span className="helper-orb flex size-8 rounded-full" data-state={running ? "working" : "idle"}>
              <span className="flex size-full items-center justify-center rounded-full bg-primary text-primary-foreground">
                <Sparkles className="size-4" aria-hidden />
              </span>
            </span>
            <div className="min-w-0 flex-1">
              <p className="leading-tight font-medium">Claude</p>
              <p className="truncate text-xs text-muted-foreground">{running ? "Working…" : "Travel helper"}</p>
            </div>
            {messages.length > 0 && (
              <Button variant="ghost" size="icon-sm" onClick={fresh} disabled={running} aria-label="New conversation">
                <MessageSquarePlus aria-hidden />
              </Button>
            )}
            <Button variant="ghost" size="icon-sm" onClick={close} aria-label="Close">
              <X aria-hidden />
            </Button>
          </div>
          <div ref={scroller} aria-live="polite" className="flex-1 space-y-4 overflow-y-auto p-4">
            {!messages.length && (
              <div className="space-y-3">
                <p className="text-sm text-muted-foreground">Ask me to add interviews, plan a trip, find flights or pick a card. I can see your whole season; anything I change shows up as a card for you to apply.</p>
                <div className="flex flex-wrap gap-2">
                  {SUGGESTIONS.map((s) => (
                    <Button key={s} variant="outline" size="sm" className="h-auto rounded-full py-1.5 whitespace-normal" onClick={() => send(s)}>
                      {s}
                    </Button>
                  ))}
                </div>
              </div>
            )}
            {messages.map((m) => {
              if (m.role === "user")
                return (
                  <p key={m.id} className="ml-auto w-fit max-w-[85%] rounded-3xl rounded-br-md bg-primary px-4 py-2 text-sm text-primary-foreground">
                    {typeof m.content === "string" ? m.content : ""}
                  </p>
                );
              if (m.role !== "assistant") return null;
              return (
                <div key={m.id} className="space-y-2">
                  {m.content && <p className="rounded-3xl rounded-bl-md bg-muted px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap">{m.content}</p>}
                  {m.toolCalls?.map((tc) => (
                    <div key={tc.id}>{renderToolCall({ toolCall: tc, toolMessage: toolMessages.get(tc.id) })}</div>
                  ))}
                </div>
              );
            })}
            {error && !running && (
              <div role="alert" className="space-y-2 rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive">
                <p>{HELPER_ERROR_TEXT[error]}</p>
                {HELPER_ERROR_ACTION[error] === "fresh" && <Button size="sm" onClick={fresh}>Start a new conversation</Button>}
                {HELPER_ERROR_ACTION[error] === "signin" && <a href="/login" className="underline">Sign in again</a>}
              </div>
            )}
          </div>
          <form
            className="flex shrink-0 items-center gap-2 border-t p-3"
            onSubmit={(e) => {
              e.preventDefault();
              void send(input);
            }}
          >
            <label htmlFor="helper-input" className="sr-only">
              Message Claude
            </label>
            <input
              id="helper-input"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask about your trips…"
              className="h-10 min-w-0 flex-1 rounded-full border bg-card px-4 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/30"
            />
            <Button type="submit" size="icon-lg" className="rounded-full" disabled={!input.trim()} aria-label="Send">
              {running ? <Loader2 className="animate-spin" /> : <Send />}
            </Button>
          </form>
        </aside>
      ) : (
        <Button onClick={() => setOpen(true)} size="lg" className="fixed right-5 bottom-5 z-40 rounded-full shadow-lg">
          <Sparkles aria-hidden /> Ask Claude
        </Button>
      )}
    </div>
  );
}
