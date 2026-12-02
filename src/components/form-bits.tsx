"use client";

import { useRef, useState, useTransition } from "react";
import { useFormStatus } from "react-dom";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

type ButtonProps = React.ComponentProps<typeof Button>;

/** Submit button for server-action forms: disabled with a spinner while saving. */
export function SubmitButton({ children, pendingLabel = "Saving…", ...props }: ButtonProps & { pendingLabel?: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending || props.disabled} aria-busy={pending} {...props}>
      {pending && <Loader2 className="animate-spin" aria-hidden />}
      {pending ? pendingLabel : children}
    </Button>
  );
}

const isRedirect = (e: unknown) =>
  typeof e === "object" && e !== null && "digest" in e && String((e as { digest: unknown }).digest).startsWith("NEXT_REDIRECT");

/**
 * Form that runs a server action, then shows a toast and (optionally) clears itself.
 * For actions that stay on the page; actions that redirect use the ?toast= flash instead.
 */
export function ActionForm({
  action,
  success,
  reset = true,
  className,
  children,
}: {
  action: (formData: FormData) => Promise<unknown>;
  success: string;
  reset?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLFormElement>(null);
  return (
    <form
      ref={ref}
      className={className}
      action={async (fd) => {
        try {
          await action(fd);
          toast.success(success);
          if (reset) ref.current?.reset();
        } catch (e) {
          if (isRedirect(e)) throw e;
          toast.error("That didn't save. Please try again.");
        }
      }}
    >
      {children}
    </form>
  );
}

/** Button that asks before running a destructive server action. */
export function ConfirmButton({
  action,
  title,
  description,
  confirmLabel = "Yes",
  success,
  children,
  variant = "outline",
  size = "default",
  className,
  "aria-label": ariaLabel,
}: {
  action: () => Promise<unknown>;
  title: string;
  description?: string;
  confirmLabel?: string;
  success?: string;
  children: React.ReactNode;
  variant?: ButtonProps["variant"];
  size?: ButtonProps["size"];
  className?: string;
  "aria-label"?: string;
}) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger render={<Button variant={variant} size={size} className={className} aria-label={ariaLabel} />}>
        {children}
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          {description && <AlertDialogDescription>{description}</AlertDialogDescription>}
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Never mind</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={pending}
            onClick={() =>
              start(async () => {
                try {
                  await action();
                  setOpen(false);
                  if (success) toast.success(success);
                  router.refresh();
                } catch (e) {
                  if (isRedirect(e)) throw e;
                  toast.error("That didn't work. Please try again.");
                }
              })
            }
          >
            {pending && <Loader2 className="animate-spin" aria-hidden />}
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Save + Cancel row for full-page forms. */
export function FormActions({ label, cancelHref }: { label: string; cancelHref: string }) {
  return (
    <div className="flex flex-wrap items-center gap-2 border-t pt-5">
      <SubmitButton size="lg">{label}</SubmitButton>
      <a href={cancelHref} className={buttonVariants({ variant: "ghost", size: "lg" })}>
        Cancel
      </a>
    </div>
  );
}
