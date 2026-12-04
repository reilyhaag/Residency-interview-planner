import { MessageSquarePlus, Sparkles } from "lucide-react";
import { requireUser } from "@/auth";
import { Empty, PageHeader } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { AskButton } from "@/components/assistant/AskButton";
import { FeedbackForm } from "@/components/feedback/FeedbackForm";
import { FeedbackStatusSelect } from "@/components/feedback/FeedbackStatusSelect";
import { FEEDBACK_IMPORTANCE_LABELS, FEEDBACK_STATUS_LABELS, FEEDBACK_TYPE_LABELS, isFeedbackAdmin, listFeedback, type FeedbackRow } from "@/lib/feedback";

export const metadata = { title: "Feedback · Interview Planner" };

const FEEDBACK_STARTER = "I have an idea or a problem with the app. Ask me about it one question at a time, then write it up as a feature request.";

const statusVariant = { new: "info", planned: "warning", done: "success", declined: "quiet" } as const;
const when = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York" });

function Section({ label, children }: { label: string; children: string | null }) {
  if (!children) return null;
  return (
    <div>
      <p className="text-sm font-medium text-muted-foreground">{label}</p>
      <p className="whitespace-pre-line text-pretty">{children}</p>
    </div>
  );
}

function FeedbackCard({ f, admin }: { f: FeedbackRow; admin: boolean }) {
  return (
    <Card id={f.id} className="scroll-mt-24">
      <CardHeader>
        <CardTitle className="text-lg">{f.title}</CardTitle>
        <CardDescription className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span>{when(f.createdAt)}</span>
          {admin && f.authorName && <span>· {f.authorName}</span>}
          {f.source === "helper" && (
            <span className="inline-flex items-center gap-1">
              · <Sparkles className="size-3.5" aria-hidden /> with the helper
            </span>
          )}
        </CardDescription>
        <div className="flex flex-wrap gap-1.5 pt-1">
          <Badge variant={f.type === "problem" ? "danger" : "secondary"}>{FEEDBACK_TYPE_LABELS[f.type]}</Badge>
          <Badge variant="outline">{FEEDBACK_IMPORTANCE_LABELS[f.importance]}</Badge>
          {!admin && <Badge variant={statusVariant[f.status]}>{FEEDBACK_STATUS_LABELS[f.status]}</Badge>}
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <Section label="The request">{f.summary}</Section>
        <Section label="What's hard now">{f.problem}</Section>
        <Section label="When it comes up">{f.situation}</Section>
        <Section label="How it should work">{f.idealOutcome}</Section>
        {admin && f.page && <Section label="Page">{f.page}</Section>}
        {admin && <FeedbackStatusSelect id={f.id} status={f.status} />}
      </CardContent>
    </Card>
  );
}

export default async function FeedbackPage() {
  const user = await requireUser();
  const admin = isFeedbackAdmin(user.email);
  const items = await listFeedback(user);
  return (
    <div className="max-w-3xl">
      <PageHeader title="Feedback" subtitle="Ideas for the app, or something that isn't working. It goes to the people who build Interview Planner." />
      <div className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Tell us what would help</CardTitle>
            <CardDescription>The helper asks a few questions and writes it up for you.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <AskButton size="lg" prompt={FEEDBACK_STARTER}>
              <Sparkles aria-hidden /> Talk it through with the helper
            </AskButton>
            <details className="group">
              <summary className="flex cursor-pointer list-none items-center gap-2 font-medium text-primary underline-offset-4 hover:underline">
                <MessageSquarePlus className="size-4" aria-hidden /> Or write it yourself
              </summary>
              <div className="pt-4">
                <FeedbackForm />
              </div>
            </details>
          </CardContent>
        </Card>

        <section className="space-y-3" aria-labelledby="feedback-list">
          <h2 id="feedback-list" className="text-lg font-semibold">
            {admin ? "Everyone's feedback" : "What you've sent"}
          </h2>
          {items.length ? items.map((f) => <FeedbackCard key={f.id} f={f} admin={admin} />) : <Empty>Nothing yet. Anything you send shows up here.</Empty>}
        </section>
      </div>
    </div>
  );
}
