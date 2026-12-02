import { AsyncLocalStorage } from "node:async_hooks";
import { BuiltInAgent, CopilotRuntime, createCopilotRuntimeHandler } from "@copilotkit/runtime/v2";
import { currentUser } from "@/auth";
import { runClaude } from "@/lib/agent/claude-agent";
import type { AgentUser } from "@/lib/agent/server-tools";

export const runtime = "nodejs";
export const maxDuration = 300;

const currentAgentUser = new AsyncLocalStorage<AgentUser>();

const agent = new BuiltInAgent({
  type: "custom",
  factory: ({ input, abortSignal }) => {
    const user = currentAgentUser.getStore();
    if (!user) throw new Error("Not signed in");
    return runClaude(input, abortSignal, user);
  },
});

const handler = createCopilotRuntimeHandler({
  runtime: new CopilotRuntime({
    agents: { default: agent },
    // Threads belong to the signed-in user (authed() sets this before the handler runs).
    identifyUser: () => {
      const user = currentAgentUser.getStore();
      if (!user) throw new Error("Not signed in");
      return { id: user.userId, name: user.email };
    },
  }),
  basePath: "/api/copilotkit",
});

async function authed(req: Request) {
  const user = await currentUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  return currentAgentUser.run({ userId: user.id, email: user.email }, () => handler(req));
}

export { authed as GET, authed as POST, authed as PATCH, authed as DELETE };
