# Mix & Match Filament

The AU shop can offer volume discounts on eligible standalone single rolls from
any product page or from `/filament-mix`. The cart counts quantities rather
than distinct colours and uses only the highest qualifying tier: 5+ or 10+.
Medusa computes real line adjustments; the storefront only displays progress.
Fixed kits, preorders, excluded variants and non-AUD carts do not qualify.

## Prepare an isolated offer

1. Review landed costs, tax, shipping, and existing campaign/coupon stacking to
   approve the two percentages. There are no default discounts.
2. In the isolated commerce preview only, set `FILAMENT_BULK_CATALOG` on the
   Medusa server and worker to a JSON object of published product IDs and eligible
   single-roll variant IDs, e.g. `{"prod_example":["variant_example"]}`.
   Do not include fixed kits, multipacks, or discounted clearance stock. Blank
   disables the feature. Eligible products still follow the Store sales channel.
3. With the preview's `FILAMENT_BULK_CATALOG` loaded, provide
   `FILAMENT_BULK_5_PERCENT` and `FILAMENT_BULK_10_PERCENT` to the script
   process. From the repo root run:
   `pnpm --filter=@3dbyte-tech-store/backend exec medusa exec ./src/scripts/prepare-filament-bulk-promotions.ts`.
   This creates two **drafts** and refuses to overwrite existing records.
4. Leave the native condition and target rules intact. Activate both drafts only
   in the preview, then test guest and signed-in carts, mixed colours, crossings
   up/down at 5 and 10, inventory rejection, coupon interactions, shipping/GST,
   Stripe test payment, and order totals. Other eligible promotions can stack
   according to Medusa's existing rules, so verify margin before any live use.
5. If approved to launch, configure the approved production catalogue and rates
   in the production backend separately. No production data/keys are needed for
   preview testing. To turn it off, unpublish either tier (both are required)
   or clear the catalogue in the backend and redeploy. Affected carts reprice
   on refresh or mutation; previously completed orders are unchanged.

The feature branch does not activate any campaign or configure any live prices.
