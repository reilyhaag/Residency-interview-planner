// Runs migrations, then seeds the fellowship program list. Plain JS so it runs in production without tsx.
import { readFileSync } from "node:fs";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");

// One connection, so the advisory lock below covers everything this script does.
const sql = postgres(url, { max: 1, onnotice: () => {} });

// Two deploys (or replicas) starting together: the second waits here until the first is done.
await sql`select pg_advisory_lock(hashtext('interview-planner-migrate'))`;
try {
  await migrate(drizzle(sql), { migrationsFolder: "./drizzle" });

  const programs = JSON.parse(readFileSync(new URL("../data/fellowship-programs.json", import.meta.url), "utf8"));
  const ids = programs.map((p) => p.id);
  // Old residency ids whose fellowship entry has a different slug.
  const RENAMED = {
    "harvard-combined": "bch", "cedars-sinai": "cedars", "johns-hopkins": "hopkins", "mayo-rochester": "mayo",
    "nyu-langone": "nyu", "rothman-jefferson": "rothman", "uw-seattle": "uw", "ut-southwestern": "utsw",
    "case-western": "uh-cleveland", "ut-health-san-antonio": "uthscsa", "baylor-houston": "baylor", allegheny: "agh",
    "union-memorial": "union-memorial", "wake-forest": "wake", "atrium-carolinas": "orthocarolina", "uf-gainesville": "uf",
  };

  // Seeding is all or nothing: a failure leaves the list as it was.
  const { moved, removed } = await sql.begin(async (tx) => {
    // Seed programs (src/data/fellowship-programs.json). Updates seeded rows in place; never touches ones people added.
    for (const p of programs) {
      await tx`
        insert into programs (id, name, hospital, city, state, lat, lng, specialty, source)
        values (${p.id}, ${p.name}, ${p.hospital}, ${p.city}, ${p.state}, ${p.lat}, ${p.lng}, ${p.type}, 'seed')
        on conflict (id) do update set
          name = excluded.name, hospital = excluded.hospital, city = excluded.city, state = excluded.state,
          -- Once a program's exact address is resolved on Google (address set), keep that location.
          lat = case when programs.address is null then excluded.lat else programs.lat end,
          lng = case when programs.address is null then excluded.lng else programs.lng end,
          specialty = excluded.specialty
        where programs.source = 'seed'`;
    }
    // Seeded programs no longer on the list (the old residency list): move interviews to the same program on the
    // new list when there is one ("hss" -> "sm-hss"), then remove the ones nothing points at. Old residency ids
    // move to the sports medicine entry, the only list there was when they were replaced.
    const stale = await tx`select id from programs where source = 'seed' and id <> all(${ids})`;
    let moved = 0;
    for (const { id } of stale) {
      const slug = RENAMED[id] ?? id;
      const target = programs.find((p) => p.slug === slug && p.type === "sports_medicine") ?? programs.find((p) => p.slug === slug);
      if (target) moved += (await tx`update interviews set program_id = ${target.id} where program_id = ${id}`).count;
    }
    const removed = await tx`
      delete from programs p where p.source = 'seed' and p.id <> all(${ids})
      and not exists (select 1 from interviews i where i.program_id = p.id)`;
    return { moved, removed: removed.count };
  });

  // Housekeeping: helper conversations untouched for 30 days (lib/agent/transcript.ts), cached API answers older
  // than the longest cache (90 days), and usage counters older than a week.
  const threads = await sql`delete from agent_threads where updated_at < now() - interval '30 days'`;
  const cache = await sql`delete from api_cache where fetched_at < now() - interval '90 days'`;
  const usage = await sql`delete from usage_counters where bucket < to_char(now() - interval '7 days', 'YYYY-MM-DD')`;

  console.log(
    `Migrations applied; ${programs.length} programs seeded; ${moved} interviews moved, ${removed} old programs removed; ` +
      `pruned ${threads.count} old conversations, ${cache.count} cache rows, ${usage.count} usage counters.`,
  );
} finally {
  await sql`select pg_advisory_unlock(hashtext('interview-planner-migrate'))`.catch(() => {});
  await sql.end();
}
