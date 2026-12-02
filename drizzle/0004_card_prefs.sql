ALTER TABLE "profiles" ALTER COLUMN "max_annual_fee" SET DEFAULT 1000;--> statement-breakpoint
ALTER TABLE "profiles" ALTER COLUMN "lounge_visit_value" SET DEFAULT 40;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "lounge_guests" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "welcome_offers" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "avoided_airlines" jsonb DEFAULT '[]'::jsonb NOT NULL;