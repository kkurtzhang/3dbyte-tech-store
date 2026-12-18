import { Migration } from "@medusajs/framework/mikro-orm/migrations"

export class Migration20261218100000 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`create table "filament_bulk_selection" (
      "id" text primary key check ("id" = 'active'),
      "revision" integer not null check ("revision" > 0),
      "catalog" jsonb not null check (jsonb_typeof("catalog") = 'object'),
      "updated_by" text not null,
      "created_at" timestamptz not null default now(),
      "updated_at" timestamptz not null default now(),
      "deleted_at" timestamptz null
    )`)
  }

  override async down(): Promise<void> {
    this.addSql('drop table if exists "filament_bulk_selection"')
  }
}
