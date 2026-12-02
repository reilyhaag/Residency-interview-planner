// App-level building blocks on top of shadcn/ui (Base UI, Luma style).
import { Children, cloneElement, isValidElement, useId } from "react";
import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button as UIButton, buttonVariants } from "@/components/ui/button";
import { Card as UICard, CardContent } from "@/components/ui/card";
import { Input as UIInput } from "@/components/ui/input";
import { Textarea as UITextarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/ui/native-select";
import { Field as UIField, FieldDescription, FieldLabel } from "@/components/ui/field";

type Variant = "primary" | "secondary" | "danger" | "ghost";
const variantMap = { primary: "default", secondary: "outline", danger: "destructive", ghost: "ghost" } as const;
type Size = "default" | "sm" | "lg";

export function Button({
  variant = "primary",
  size = "default",
  ...props
}: Omit<React.ComponentProps<typeof UIButton>, "variant" | "size"> & { variant?: Variant; size?: Size }) {
  return <UIButton variant={variantMap[variant]} size={size} {...props} />;
}

export function LinkButton({
  variant = "primary",
  size = "default",
  className,
  ...props
}: React.ComponentProps<typeof Link> & { variant?: Variant; size?: Size }) {
  return <Link className={cn(buttonVariants({ variant: variantMap[variant], size }), className)} {...props} />;
}

/** Card with a single padded body (used for forms). */
export function Card({ className, children, ...props }: React.ComponentProps<typeof UICard>) {
  return (
    <UICard className={className} {...props}>
      <CardContent>{children}</CardContent>
    </UICard>
  );
}

/** Standard page header: optional back link, title, subtitle and actions. */
export function PageHeader({
  title,
  subtitle,
  back,
  actions,
  children,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  back?: { href: string; label: string };
  actions?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <div data-agent-page className="mb-6 flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
      <div className="min-w-0 space-y-1">
        {back && (
          <Link
            href={back.href}
            className="-ml-1 inline-flex items-center gap-0.5 rounded-lg px-1 text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/30"
          >
            <ChevronLeft className="size-4" aria-hidden /> {back.label}
          </Link>
        )}
        <h1 className="font-heading text-2xl font-semibold tracking-tight text-balance">{title}</h1>
        {subtitle && <div className="text-sm text-muted-foreground">{subtitle}</div>}
        {children}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

/** @deprecated use PageHeader */
export function PageTitle({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return <PageHeader title={children} actions={action} />;
}

/** Labelled form field. Links the label to its control (one child element). */
export function Field({
  label,
  hint,
  required,
  children,
}: {
  label: string;
  hint?: string;
  required?: boolean;
  children: React.ReactElement<{ id?: string; "aria-describedby"?: string }>;
}) {
  const autoId = useId();
  const child = Children.only(children);
  const id = (isValidElement(child) && child.props.id) || autoId;
  const hintId = hint ? `${id}-hint` : undefined;
  return (
    <UIField>
      <FieldLabel htmlFor={id} className="font-medium">
        {label}
        {required && (
          <span className="text-muted-foreground" aria-hidden>
            {" "}
            *
          </span>
        )}
      </FieldLabel>
      {cloneElement(child, { id, ...(hintId ? { "aria-describedby": hintId } : {}) })}
      {hint && <FieldDescription id={hintId}>{hint}</FieldDescription>}
    </UIField>
  );
}

const control = "h-10 px-3 text-base";

export function Input({ className, ...props }: React.ComponentProps<"input">) {
  return <UIInput className={cn(control, className)} {...props} />;
}

export function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return <UITextarea rows={3} className={cn("px-3 py-2 text-base", className)} {...props} />;
}

export function Select(props: React.ComponentProps<typeof NativeSelect>) {
  return <NativeSelect size="lg" {...props} />;
}

export function Empty({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("rounded-3xl border border-dashed border-border px-6 py-8 text-center text-sm text-muted-foreground", className)}>
      {children}
    </div>
  );
}

/** Muted one-liner for an empty list inside a card. */
export function NothingYet({ children }: { children: React.ReactNode }) {
  return <p className="text-sm text-muted-foreground">{children}</p>;
}
