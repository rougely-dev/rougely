CREATE TABLE "rank_snapshots" (
	"id" serial PRIMARY KEY NOT NULL,
	"asin" text NOT NULL,
	"rank" integer NOT NULL,
	"units" integer NOT NULL,
	"at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX "rank_snapshots_asin_at_idx" ON "rank_snapshots" USING btree ("asin","at");