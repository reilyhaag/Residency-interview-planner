CREATE TABLE "rental_cars" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"interview_id" text NOT NULL,
	"company" text NOT NULL,
	"pickup" text NOT NULL,
	"pickup_date" text NOT NULL,
	"dropoff" text NOT NULL,
	"dropoff_date" text NOT NULL,
	"price" integer,
	"status" text DEFAULT 'tentative' NOT NULL,
	"confirmation" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "flight_selections" ADD COLUMN "risk_accepted" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "interviews" ADD COLUMN "hotel_night_before" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "rental_cars" ADD CONSTRAINT "rental_cars_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "rental_cars_user_interview_idx" ON "rental_cars" USING btree ("user_id","interview_id");