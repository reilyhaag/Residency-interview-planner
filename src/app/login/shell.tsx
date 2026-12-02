import { Plane } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

/** The card around the sign-in form and the "Check your email" screen. */
export function LoginShell({ description, children }: { description: string; children: React.ReactNode }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background p-4">
      <Card className="w-full max-w-sm">
        <CardHeader className="text-center">
          <span className="mx-auto flex size-10 items-center justify-center rounded-full bg-primary text-primary-foreground">
            <Plane className="size-5" aria-hidden />
          </span>
          <CardTitle className="text-xl font-medium">Interview Planner</CardTitle>
          <CardDescription>{description}</CardDescription>
        </CardHeader>
        <CardContent>{children}</CardContent>
      </Card>
    </main>
  );
}
