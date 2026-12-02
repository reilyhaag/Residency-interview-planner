CREATE TABLE "usage_counters" (
	"key" text NOT NULL,
	"bucket" text NOT NULL,
	"kind" text NOT NULL,
	"count" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "usage_counters_key_bucket_kind_pk" PRIMARY KEY("key","bucket","kind")
);
--> statement-breakpoint
CREATE INDEX "agent_threads_user_idx" ON "agent_threads" USING btree ("user_id","updated_at");--> statement-breakpoint
CREATE INDEX "programs_specialty_idx" ON "programs" USING btree ("specialty");--> statement-breakpoint
CREATE INDEX "programs_created_by_idx" ON "programs" USING btree ("created_by");