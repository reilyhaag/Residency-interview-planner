// Runs migrations, then seeds the orthopaedic surgery program list. Plain JS so it runs in production without tsx.
import { readFileSync } from "node:fs";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");

const sql = postgres(url, { max: 1, onnotice: () => {} });
await migrate(drizzle(sql), { migrationsFolder: "./drizzle" });

// Seed programs (src/data/ortho-programs.json). Updates seeded rows in place; never touches ones people added.
const programs = JSON.parse(readFileSync(new URL("../data/ortho-programs.json", import.meta.url), "utf8"));
for (const p of programs) {
  await sql`
    insert into programs (id, name, hospital, city, state, lat, lng, source)
    values (${p.id}, ${p.name}, ${p.hospital}, ${p.city}, ${p.state}, ${p.lat}, ${p.lng}, 'seed')
    on conflict (id) do update set
      name = excluded.name, hospital = excluded.hospital, city = excluded.city, state = excluded.state,
      lat = excluded.lat, lng = excluded.lng
    where programs.source = 'seed'`;
}
await sql.end();
console.log(`Migrations applied; ${programs.length} programs seeded.`);
