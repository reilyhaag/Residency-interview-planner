CREATE TABLE "hotel_selections" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"stay_key" text NOT NULL,
	"check_in" text NOT NULL,
	"check_out" text NOT NULL,
	"hotel" jsonb NOT NULL,
	"status" text DEFAULT 'tentative' NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "hotel_selections" ADD CONSTRAINT "hotel_selections_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "hotel_selections_user_stay_idx" ON "hotel_selections" USING btree ("user_id","stay_key");