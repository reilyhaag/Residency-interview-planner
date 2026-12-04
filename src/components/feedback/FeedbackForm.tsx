"use client";

import { useActionState, useEffect, useRef } from "react";
import { toast } from "sonner";
import { Field, Select, Textarea } from "@/components/kit";
import { SubmitButton } from "@/components/form-bits";
import { sendFeedbackForm } from "@/lib/feedback-actions";

export function FeedbackForm() {
  const [state, action] = useActionState(sendFeedbackForm, null);
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok) {
      toast.success("Thanks. Your feedback was sent.");
      form.current?.reset();
    }
  }, [state]);
  return (
    <form ref={form} action={action} className="space-y-4">
      <Field label="Is it an idea or a problem?">
        <Select name="type" defaultValue="idea">
          <option value="idea">An idea or something new</option>
          <option value="problem">Something isn&apos;t working</option>
          <option value="other">Something else</option>
        </Select>
      </Field>
      <Field label="What would you like?" required>
        <Textarea name="summary" required rows={3} placeholder="e.g. Show which flights have lounge access at the connection" />
      </Field>
      <Field label="What's hard about it now?" hint="Optional. What were you trying to do?">
        <Textarea name="problem" rows={3} />
      </Field>
      <Field label="How much would it help?">
        <Select name="importance" defaultValue="would_help">
          <option value="nice_to_have">Nice to have</option>
          <option value="would_help">Would help</option>
          <option value="important">Important to me</option>
        </Select>
      </Field>
      {state && !state.ok && (
        <p role="alert" className="rounded-2xl bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {state.error}
        </p>
      )}
      <SubmitButton pendingLabel="Sending…">Send feedback</SubmitButton>
    </form>
  );
}
