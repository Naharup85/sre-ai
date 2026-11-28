ALTER TABLE "deployments" ADD COLUMN IF NOT EXISTS "trigger" text DEFAULT 'manual' NOT NULL;--> statement-breakpoint
ALTER TABLE "deployments" ADD COLUMN IF NOT EXISTS "github_delivery_id" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "auto_deploy" boolean DEFAULT true NOT NULL;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "deployments" ADD CONSTRAINT "deployments_github_delivery_id_unique" UNIQUE("github_delivery_id");
EXCEPTION
 WHEN duplicate_object THEN null;
 WHEN duplicate_table THEN null;
END $$;
