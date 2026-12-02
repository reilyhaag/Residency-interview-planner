ALTER TABLE "programs" ALTER COLUMN "specialty" SET DEFAULT 'sports_medicine';--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "fellowship_type" text DEFAULT 'sports_medicine' NOT NULL;