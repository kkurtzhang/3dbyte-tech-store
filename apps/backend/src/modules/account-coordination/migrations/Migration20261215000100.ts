import { Migration } from "@medusajs/framework/mikro-orm/migrations";

// Private capability digests and operation receipts. Never linked to the Store graph.
// Intentionally independent of cart-table migration order and public metadata.
export class Migration20261215000100 extends Migration {
  override async up(): Promise<void> {
    this.addSql(`create table if not exists shopping_cart_grant (
      cart_id text primary key, mix_digest text not null, transfer_digest text not null,
      expires_at timestamptz not null, retired_at timestamptz,
      created_at timestamptz not null default now()
    )`);
    this.addSql(`create table if not exists shopping_cart_operation (
      cart_id text not null, operation_id text not null, selection_hash text not null, confirmed_at timestamptz,
      created_at timestamptz not null default now(), primary key (cart_id, operation_id)
    )`);
  }
  override async down(): Promise<void> {
    this.addSql("drop table if exists shopping_cart_operation");
    this.addSql("drop table if exists shopping_cart_grant");
  }
}
