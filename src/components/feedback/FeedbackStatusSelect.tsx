"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { Field, Select } from "@/components/kit";
import { setFeedbackStatus } from "@/lib/feedback-actions";

type FeedbackStatus = "new" | "planned" | "done" | "declined";
const OPTIONS: [FeedbackStatus, string][] = [
  ["new", "New"],
  ["planned", "Planned"],
  ["done", "Done"],
  ["declined", "Not planned"],
];

/** For feedback admins: where a request stands. */
export function FeedbackStatusSelect({ id, status }: { id: string; status: FeedbackStatus }) {
  const [pending, start] = useTransition();
  return (
    <div className="max-w-48">
      <Field label="Status">
        <Select
          defaultValue={status}
          disabled={pending}
          onChange={(e) => {
            const next = e.target.value as FeedbackStatus;
            start(async () => {
              try {
                await setFeedbackStatus(id, next);
              } catch {
                toast.error("Couldn't change the status.");
              }
            });
          }}
        >
          {OPTIONS.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </Select>
      </Field>
    </div>
  );
}
