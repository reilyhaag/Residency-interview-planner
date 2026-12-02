import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod/v4";
import type { AgendaItem } from "./agenda-table";

/**
 * Reads any pasted interview schedule (a spreadsheet, an email, notes) into AgendaItems with Claude, using
 * structured output so the result always fits the schema (fellowship interviews). Returns null when Claude isn't set up or the call fails,
 * and the caller falls back to the rule-based parser.
 */
const MODEL = process.env.AGENT_MODEL || "claude-opus-5-5";

const Event = z.object({
  kind: z.enum(["social", "tour", "second_look", "other"]),
  title: z.string().describe('Short name, e.g. "Dinner", "Social", "Virtual social", "Hospital tour"'),
  date: z.string().describe("YYYY-MM-DD"),
  startTime: z.string().nullable().describe("HH:MM 24-hour, local; null if not given"),
  endTime: z.string().nullable().describe("HH:MM 24-hour, local; null if not given"),
  inPerson: z.boolean().describe("false for virtual / Zoom events"),
});

const Item = z.object({
  programText: z.string().describe("The program or hospital as the applicant wrote it (from the address if there's no program column)"),
  date: z.string().nullable().describe("Interview day, YYYY-MM-DD"),
  yearGuessed: z.boolean().describe("true if the year wasn't written and you inferred it"),
  startTime: z.string().nullable().describe("Interview day start, HH:MM 24-hour local; null if TBD"),
  endTime: z.string().nullable().describe("Interview day end, HH:MM 24-hour local; null if not given"),
  timeZone: z.string().nullable().describe('Zone as written, e.g. "EST"; null if none'),
  address: z.string().nullable().describe("Where to show up, cleaned of links and markup; a hospital name alone is fine; null if TBD or missing"),
  events: z.array(Event).describe("Other events: socials, dinners, receptions, tours, second looks. Not the interview day itself."),
  notes: z.array(z.string()).describe("Anything useful that didn't fit (room numbers, 'Sports Med conference first', a social with no date)"),
});

const Result = z.object({ interviews: z.array(Item) });

const INSTRUCTIONS = `Extract every orthopaedic fellowship interview from the pasted text into the schema.

Rules:
- One entry per interview. Keep the order they appear in.
- Dates are YYYY-MM-DD. Interview season runs roughly October to March; when a year is missing, infer it from nearby dates and set yearGuessed.
- Times are local 24-hour HH:MM. "6:30AM - 6:00PM" is 06:30–18:00. "12:00-4:00PM" is 12:00–16:00. "TBD" means null. Keep the time zone abbreviation as written.
- The social / reception / dinner column becomes an event. Resolve relative dates ("the evening before your interview" is the day before the interview; leave its time null if none is given). "virtual", "Zoom" mean inPerson false. "none", "none?", "TBD", blank mean no event.
- Remove Markdown link syntax and URLs from addresses: "[535 E 70th Street](https://…)" becomes "535 E 70th Street". "TBD" means null.
- Never invent times, addresses or events that aren't in the text. If a row is missing a column, work out what each cell is from its content.
- Ignore header rows and anything that isn't an interview.`;

export async function extractAgendaWithClaude(text: string): Promise<AgendaItem[] | null> {
  if (!process.env.ANTHROPIC_API_KEY) return null;
  try {
    const client = new Anthropic();
    const response = await client.messages.parse({
      model: MODEL,
      max_tokens: 16000,
      system: INSTRUCTIONS,
      messages: [{ role: "user", content: `Today is ${new Date().toISOString().slice(0, 10)}.\n\n<pasted>\n${text.slice(0, 40_000)}\n</pasted>` }],
      output_config: { format: zodOutputFormat(Result), effort: "low" },
    });
    if (response.stop_reason === "refusal" || !response.parsed_output) return null;
    return response.parsed_output.interviews.map((r, i) => ({ ...r, line: i + 1 }));
  } catch (e) {
    console.error("[agenda] Claude extraction failed; using the rule-based parser", e instanceof Error ? e.message : e);
    return null;
  }
}
