// Authorization against a real database: one person can't read or change another's interviews, events, picks
// or private programs, and only admins manage people. Creates its own throwaway database next to DATABASE_URL
// (CI's Postgres service; locally, whatever .env points at) and drops it afterwards. Skips without DATABASE_URL.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import postgres from "postgres";

const base = process.env.DATABASE_URL;
const dbName = `planner_test_${Date.now()}_${process.pid}`;

vi.mock("server-only", () => ({}));
const who = vi.hoisted(() => ({ current: { id: "", email: "" } }));
vi.mock("@/auth", () => ({ requireUser: async () => who.current, currentUser: async () => who.current }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));

type Actions = typeof import("./actions");
const A = { id: "user-a", email: "a@example.com" };
const B = { id: "user-b", email: "b@example.com" };
const ADMIN = { id: "user-admin", email: "admin@example.com" };

describe.skipIf(!base)("authorization (database)", () => {
  let actions: Actions;
  let raw: ReturnType<typeof postgres>;
  let admin: ReturnType<typeof postgres>;
  let aInterview: string;
  let aEvent: string;
  let aProgram: string;

  beforeAll(async () => {
    admin = postgres(base!, { max: 1, onnotice: () => {} });
    await admin.unsafe(`create database ${dbName}`);
    const url = new URL(base!);
    url.pathname = `/${dbName}`;
    process.env.DATABASE_URL = url.toString();
    process.env.ADMIN_EMAILS = ADMIN.email;
    raw = postgres(url.toString(), { max: 1, onnotice: () => {} });
    const { drizzle } = await import("drizzle-orm/postgres-js");
    const { migrate } = await import("drizzle-orm/postgres-js/migrator");
    await migrate(drizzle(raw), { migrationsFolder: "./drizzle" });
    await raw`insert into programs (id, name, hospital, city, state, lat, lng, specialty, source) values ('sm-hss', 'Hospital for Special Surgery Sports Medicine', 'HSS', 'New York', 'NY', 40.7652, -73.9531, 'sports_medicine', 'seed')`;
    for (const u of [A, B, ADMIN]) await raw`insert into "user" (id, email) values (${u.id}, ${u.email})`;

    actions = await import("./actions");
    who.current = A;
    [aInterview] = await actions.agentAddInterviews([{ programId: "sm-hss", events: [{ date: "2027-01-07" }] }]);
    const [own] = await actions.agentAddInterviews([{ place: { name: "Private Sports Clinic", city: "Austin", state: "TX" }, events: [{ date: "2027-01-12" }] }]);
    [{ id: aEvent }] = await raw`select id from interview_events where interview_id = ${aInterview}`;
    [{ program_id: aProgram }] = await raw`select program_id from interviews where id = ${own}`;
  }, 60_000);

  afterAll(async () => {
    const g = globalThis as unknown as { pg?: { end: () => Promise<void> } };
    await g.pg?.end();
    await raw?.end();
    await admin?.unsafe(`drop database if exists ${dbName} with (force)`);
    await admin?.end();
  });

  const asB = () => (who.current = B);

  it("rental cars: saved for your own trip only, counted, and removable", async () => {
    const fd = (o: Record<string, string>) => {
      const f = new FormData();
      for (const [k, v] of Object.entries(o)) f.set(k, v);
      return f;
    };
    const car = { interviewId: aInterview, company: "Enterprise", pickup: "LGA", pickupDate: "2027-01-06", dropoff: "", dropoffDate: "2027-01-08", price: "$212", status: "booked" };
    asB();
    await expect(actions.saveRental(null, fd(car))).rejects.toThrow("Interview not found");
    who.current = A;
    expect(await actions.saveRental(null, fd({ ...car, dropoffDate: "2027-01-01" }))).toMatchObject({ ok: false });
    expect(await actions.saveRental(null, fd(car))).toEqual({ ok: true });
    const [row] = await raw`select company, dropoff, price, status from rental_cars where interview_id = ${aInterview}`;
    expect(row).toMatchObject({ company: "Enterprise", dropoff: "LGA", price: 212, status: "booked" });
    await actions.removeRental(aInterview);
    expect(await raw`select 1 from rental_cars where interview_id = ${aInterview}`).toHaveLength(0);
  });

  it("booking problems and no-hotel stays: your own picks only", async () => {
    who.current = A;
    await raw`insert into profiles (user_id, home_airport) values (${A.id}, 'LAX') on conflict (user_id) do update set home_airport = 'LAX'`;
    const { getSeasonPlan } = await import("./data");
    const [stay] = (await getSeasonPlan(A.id)).stays;
    expect(stay).toBeTruthy();
    await actions.stayWithoutHotel(stay, "With my aunt");
    const [own] = await raw`select hotel, status, paid_price from hotel_selections where user_id = ${A.id} and stay_key = ${stay.key}`;
    expect(own).toMatchObject({ status: "booked", paid_price: 0, hotel: { provider: "own", name: "With my aunt", total: 0 } });

    asB();
    await actions.setBookingProblem("hotel", stay.key, "not yours");
    who.current = A;
    expect((await raw`select problem from hotel_selections where stay_key = ${stay.key}`)[0].problem).toBeNull();
    await actions.setBookingProblem("hotel", stay.key, "  Payment failed  ");
    expect((await raw`select problem from hotel_selections where stay_key = ${stay.key}`)[0].problem).toBe("Payment failed");
    await actions.setBookingProblem("hotel", stay.key, "");
    expect((await raw`select problem from hotel_selections where stay_key = ${stay.key}`)[0].problem).toBeNull();
    await actions.clearHotel(stay.key);
  });

  it("doesn't let one person change another's interview, events or gap choices", async () => {
    asB();
    const fd = new FormData();
    fd.set("notes", "mine now");
    await expect(actions.updateInterview(aInterview, fd)).rejects.toThrow("Interview not found");
    await expect(actions.agentUpdateInterview(aInterview, { notes: "mine now" })).rejects.toThrow("Interview not found");
    await expect(actions.setContinue(aInterview, true)).rejects.toThrow("Interview not found");
    await expect(actions.agentAddEvents(aInterview, [{ date: "2027-01-08" }])).rejects.toThrow("Interview not found");
    await expect(actions.deleteEvent(aEvent)).rejects.toThrow("Interview not found");
    await expect(actions.agentApplyTripPlan({ gaps: [{ interviewId: aInterview, stay: true }] })).rejects.toThrow("Interview not found");
    await expect(actions.deleteInterview(aInterview)).rejects.toThrow("Interview not found");
    const [row] = await raw`select notes, continue_from_previous from interviews where id = ${aInterview}`;
    expect(row).toEqual({ notes: null, continue_from_previous: null });
    expect((await raw`select count(*)::int as n from interview_events where interview_id = ${aInterview}`)[0].n).toBe(1);
  });

  it("doesn't show one person's interviews or private programs to another", async () => {
    asB();
    expect(Object.keys(await actions.interviewNames())).not.toContain(aInterview);
    await expect(actions.agentAddInterviews([{ programId: aProgram, events: [{ date: "2027-02-01" }] }])).rejects.toThrow("Unknown program");
    const fd = new FormData();
    fd.set("programId", aProgram);
    fd.set("date", "2027-02-01");
    await expect(actions.createInterview(fd)).rejects.toThrow("Unknown program");
  });

  it("keeps two people's copies of the same hospital apart", async () => {
    asB();
    const [mine] = await actions.agentAddInterviews([{ place: { name: "Private Sports Clinic", city: "Austin", state: "TX" }, events: [{ date: "2027-01-20" }] }]);
    const [{ program_id }] = await raw`select program_id from interviews where id = ${mine}`;
    expect(program_id).not.toBe(aProgram);
  });

  it("only saves flights a search returned", async () => {
    asB();
    const fake = {
      id: "made-up",
      provider: "sample",
      price: 1,
      currency: "USD",
      airline: "DL",
      airlineName: "Delta",
      from: "LAX",
      to: "JFK",
      departLocal: "2027-01-06T08:00",
      arriveLocal: "2027-01-06T16:30",
      durationMin: 330,
      stops: 0,
      segments: [{ carrier: "DL", carrierName: "Delta", flightNumber: "DL1", from: "LAX", to: "JFK", departLocal: "2027-01-06T08:00", arriveLocal: "2027-01-06T16:30", durationMin: 330 }],
      cabin: "economy",
    };
    await expect(actions.pickFlight("home>x", JSON.stringify(fake))).rejects.toThrow(/isn't in a recent search/);
  });

  it("lets only admins manage people, and never removes an admin", async () => {
    asB();
    const fd = new FormData();
    fd.set("email", "friend@example.com");
    await expect(actions.inviteSomeone(fd)).rejects.toThrow(/admin/);
    await expect(actions.removeMember(A.email)).rejects.toThrow(/admin/);
    who.current = ADMIN;
    await expect(actions.removeMember(ADMIN.email)).rejects.toThrow(/ADMIN_EMAILS/);
    await actions.removeMember(A.email);
    expect(await raw`select id from "user" where id = ${A.id}`).toHaveLength(0);
    expect(await raw`select id from interviews where user_id = ${A.id}`).toHaveLength(0);
  });
  it("shows people only their own feedback, and lets only admins set its status", async () => {
    const fb = await import("./feedback-actions");
    const { listFeedback } = await import("./feedback");
    // The test before may have removed someone.
    for (const u of [A, B, ADMIN]) await raw`insert into "user" (id, email) values (${u.id}, ${u.email}) on conflict do nothing`;
    who.current = A;
    const { id } = await fb.sendHelperFeedback({ type: "idea", title: "Lounge access at connections", summary: "Show it", importance: "would_help" });
    who.current = B;
    const form = new FormData();
    form.set("summary", "Dark mode please");
    expect(await fb.sendFeedbackForm(null, form)).toMatchObject({ ok: true });
    expect((await listFeedback(B)).map((f) => f.title)).toEqual(["Dark mode please"]);
    await expect(fb.setFeedbackStatus(id, "planned")).rejects.toThrow();
    expect((await listFeedback(ADMIN)).length).toBe(2);
    who.current = ADMIN;
    await fb.setFeedbackStatus(id, "planned");
    expect((await listFeedback(A))[0].status).toBe("planned");
  });
  it("feedback API: lists tickets and closes one, only with the token or as an admin", async () => {
    process.env.FEEDBACK_API_TOKEN = "t".repeat(32);
    const list = await import("@/app/api/feedback/route");
    const one = await import("@/app/api/feedback/[id]/route");
    const req = (url: string, init: RequestInit = {}, token?: string) =>
      new Request(`http://app${url}`, { ...init, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) } });
    const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
    const good = "t".repeat(32);

    who.current = A; // signed in, not an admin
    expect((await list.GET(req("/api/feedback"))).status).toBe(401);
    expect((await list.GET(req("/api/feedback", {}, "wrong"))).status).toBe(401);

    const res = await list.GET(req("/api/feedback?status=open", {}, good));
    expect(res.status).toBe(200);
    const body = (await res.json()) as { feedback: { id: string; title: string; closed: boolean; author: { email: string } | null }[] };
    expect(body.feedback.length).toBeGreaterThan(0);
    expect(body.feedback.every((f) => !f.closed)).toBe(true);
    const target = body.feedback[0];

    const closed = await one.PATCH(req(`/api/feedback/${target.id}`, { method: "PATCH", body: JSON.stringify({ status: "closed" }) }, good), ctx(target.id));
    expect(closed.status).toBe(200);
    expect(await closed.json()).toMatchObject({ id: target.id, status: "done", closed: true });
    const open = (await (await list.GET(req("/api/feedback?status=open", {}, good))).json()) as { feedback: { id: string }[] };
    expect(open.feedback.some((f) => f.id === target.id)).toBe(false);

    expect((await one.PATCH(req("/api/feedback/x", { method: "PATCH", body: JSON.stringify({ status: "bogus" }) }, good), ctx("x"))).status).toBe(400);
    expect((await one.PATCH(req("/api/feedback/nope", { method: "PATCH", body: JSON.stringify({ status: "done" }) }, good), ctx("nope"))).status).toBe(404);
    expect((await list.GET(req("/api/feedback?status=whatever", {}, good))).status).toBe(400);

    // Paging one at a time visits every ticket exactly once.
    const all = (await (await list.GET(req("/api/feedback?limit=500", {}, good))).json()) as { feedback: { id: string }[] };
    const seen: string[] = [];
    let before: string | null = null;
    do {
      const page = (await (await list.GET(req(`/api/feedback?limit=1${before ? `&before=${encodeURIComponent(before)}` : ""}`, {}, good))).json()) as { feedback: { id: string }[]; nextBefore: string | null };
      seen.push(...page.feedback.map((f) => f.id));
      before = page.nextBefore;
    } while (before && seen.length < 50);
    expect(seen).toEqual(all.feedback.map((f) => f.id));

    delete process.env.FEEDBACK_API_TOKEN;
    who.current = ADMIN; // a signed-in feedback admin can use it from the browser
    expect((await list.GET(req("/api/feedback"))).status).toBe(200);
  });
});
