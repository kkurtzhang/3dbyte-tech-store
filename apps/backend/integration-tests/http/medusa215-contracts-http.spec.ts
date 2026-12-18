import { randomBytes, randomUUID } from "node:crypto";
import { confirmOperation, db, hash } from "../../src/lib/cart-ownership/authority";
import { createOrderAccessToken } from "../../src/lib/order-access/token";
import {
  mkdtempSync,
  mkdirSync,
  symlinkSync,
  writeFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { medusaIntegrationTestRunner } from "@medusajs/test-utils";
import { POST as addMix } from "../../src/api/store/carts/[id]/filament-mix/route";
import { POST as attachCustomer } from "../../src/api/store/carts/[id]/customer/route";
import type { IPromotionModuleService } from "@medusajs/framework/types";
import prepareFilamentBulkPromotions from "../../src/scripts/prepare-filament-bulk-promotions";
import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils";
import {
  transferCartCustomerWorkflow,
  createApiKeysWorkflow,
  createInventoryLevelsWorkflow,
  createPaymentCollectionForCartWorkflow,
  createPromotionsWorkflow,
  createShippingOptionsWorkflow,
  createShippingProfilesWorkflow,
  createStockLocationsWorkflow,
  createProductsWorkflow,
  createUserAccountWorkflow,
  createRegionsWorkflow,
  createSalesChannelsWorkflow,
  linkSalesChannelsToApiKeyWorkflow,
} from "@medusajs/medusa/core-flows";
import BundledProductModuleService from "../../src/modules/bundled-product/service";
import PreorderModuleService from "../../src/modules/preorder/service";
import { BUNDLED_PRODUCT_MODULE } from "../../src/modules/bundled-product";
import { PreorderVariantStatus } from "../../src/modules/preorder/models/preorder-variant";
import { PREORDER_MODULE } from "../../src/modules/preorder";

const enabled = process.env.MEDUSA215_CONTRACT_FIXTURE === "1";
const backend = path.resolve(__dirname, "../..");
if (enabled) {
  const storage = path.resolve(backend, "../../../..");
  if (
    process.env.DB_HOST !== "localhost" ||
    process.env.DB_PORT !== "65442" ||
    process.env.DB_USERNAME !== "postgres" ||
    process.env.DB_PASSWORD !== "contract-fixture-only" ||
    process.env.MEDUSA215_LOOPBACK_GUARD !== "1" ||
    !tmpdir().startsWith(path.join(storage, "tmp") + path.sep)
  )
    throw new Error(
      "Contract fixtures require their dedicated loopback database",
    );
  const fixture = mkdtempSync(path.join(tmpdir(), "medusa215-http-"));
  mkdirSync(path.join(fixture, "src/links"), { recursive: true });
  mkdirSync(path.join(fixture, "src/workflows/hooks"), { recursive: true });
  for (const hook of ["filament-bulk-promotions.ts", "filament-checkout-price-review.ts"]) {
    symlinkSync(path.join(backend, "src/workflows/hooks", hook),
      path.join(fixture, "src/workflows/hooks", hook));
  }
  for (const name of ["api", "modules"])
    symlinkSync(
      path.join(backend, "src", name),
      path.join(fixture, "src", name),
    );
  symlinkSync(
    path.join(backend, "node_modules"),
    path.join(fixture, "node_modules"),
  );
  symlinkSync(
    path.join(backend, "package.json"),
    path.join(fixture, "package.json"),
  );
  for (const link of [
    "bundle-product.ts",
    "bundle-item-product.ts",
    "preorder-variant-product-variant.ts",
  ])
    symlinkSync(
      path.join(backend, "src/links", link),
      path.join(fixture, "src/links", link),
    );
  writeFileSync(
    path.join(fixture, "medusa-config.js"),
    `const { defineConfig } = require("@medusajs/framework/utils")
module.exports = defineConfig({
 projectConfig: { databaseUrl: process.env.DATABASE_URL, workerMode: "server",
  http: { storeCors: "http://127.0.0.1", adminCors: "http://127.0.0.1", authCors: "http://127.0.0.1",
    jwtSecret: "synthetic-contract-fixture", cookieSecret: "synthetic-contract-fixture" } },
 admin: { disable: true }, modules: [
  { resolve: ${JSON.stringify(path.join(backend, "src/modules/account-coordination"))} },
  { resolve: "@medusajs/medusa/locking", options: { providers: [{ resolve: "@medusajs/medusa/locking-postgres", id: "locking-postgres", is_default: true }] } },
  { resolve: ${JSON.stringify(path.join(backend, "src/modules/bundled-product"))} },
  { resolve: ${JSON.stringify(path.join(backend, "src/modules/filament-bulk-config"))} },
  { resolve: ${JSON.stringify(path.join(backend, "src/modules/preorder"))} },
 ]
})`,
  );
  medusaIntegrationTestRunner({
    cwd: fixture,
    dbName: `contract215_fixture_${process.pid}`,
    testSuite: ({ api, getContainer, dbConnection }) => {
      jest.setTimeout(180000);
      it("hands off guest carts like the standard transfer and releases the lock on a closed cart", async () => {
        const container = getContainer();
        const { result: [channel] } = await createSalesChannelsWorkflow(container).run({
          input: { salesChannelsData: [{ name: "Synthetic handoff channel" }] },
        });
        const { result: [key] } = await createApiKeysWorkflow(container).run({
          input: { api_keys: [{ title: "Synthetic handoff key", type: "publishable", created_by: "fixture" }] },
        });
        await linkSalesChannelsToApiKeyWorkflow(container).run({ input: { id: key.id, add: [channel.id] } });
        const headers = { "x-publishable-api-key": key.token };
        const { result: [region] } = await createRegionsWorkflow(container).run({
          input: { regions: [{ name: "Synthetic AU", currency_code: "aud", countries: ["au"] }] },
        });
        const carts = container.resolve(Modules.CART);
        const owner = await container.resolve(Modules.CUSTOMER).createCustomers({
          email: "handoff@example.invalid", has_account: true,
        });
        const transfer = randomBytes(32).toString("hex");
        const makeCart = async () => {
          const { data } = await api.post("/store/shopping-carts", {
            region_id: region.id, mix_digest: hash(randomUUID()), transfer_digest: hash(transfer),
          }, { headers });
          await api.post(`/store/carts/${data.id}`, { email: "guest@example.invalid" }, { headers });
          return data.id as string;
        };
        const snapshot = async (id: string) => {
          const { customer_id, email } = await carts.retrieveCart(id);
          return { customer_id, email };
        };
        const handoff = async (id: string) => {
          const json = jest.fn();
          await attachCustomer({
            scope: container, params: { id }, auth_context: { actor_id: owner.id },
            headers: { "x-shopping-proof": transfer }, publishable_key_context: { sales_channel_ids: [channel.id] },
          } as never, { json } as never);
          expect(json).toHaveBeenCalledWith({ cart: expect.objectContaining({ id, customer_id: owner.id }) });
        };
        const reference = await makeCart();
        await transferCartCustomerWorkflow(container).run({ input: { id: reference, customer_id: owner.id } });
        const expected = await snapshot(reference);
        expect(expected).toEqual({ customer_id: owner.id, email: owner.email });
        const cartId = await makeCart();
        const before = await snapshot(cartId);
        expect(before.customer_id).not.toBe(owner.id);
        // Checkout finished before sign-in. Reject before changing ownership.
        await carts.updateCarts(cartId, { completed_at: new Date() });
        expect((await carts.retrieveCart(cartId)).completed_at).toBeTruthy();
        await expect(handoff(cartId)).rejects.toMatchObject({ message: "Cart not found." });
        expect(await snapshot(cartId)).toEqual(before);
        const locking = container.resolve(Modules.LOCKING);
        await locking.acquire(cartId, { expire: 10 });
        await locking.release(cartId);
        const active = await makeCart();
        const saved = await makeCart();
        await transferCartCustomerWorkflow(container).run({ input: { id: saved, customer_id: owner.id } });
        await handoff(active);
        expect(await snapshot(active)).toEqual(expected);
        expect(await snapshot(saved)).toEqual(expected);
        await handoff(active);
        const grant = await db(container)("shopping_cart_grant").where({ cart_id: active }).first();
        expect(grant.retired_at).toBeTruthy();
        expect(grant.mix_digest).toBe("");
        expect(grant.transfer_digest).toBe("");
      });

      it("reprices eligible mixed rolls through cart adds and removals", async () => {
        const container = getContainer();
        const { result: [channel] } = await createSalesChannelsWorkflow(container).run({
          input: { salesChannelsData: [{ name: "Synthetic filament channel" }] },
        });
        const { result: [key] } = await createApiKeysWorkflow(container).run({
          input: { api_keys: [{ title: "Synthetic filament key", type: "publishable", created_by: "fixture" }] },
        });
        await linkSalesChannelsToApiKeyWorkflow(container).run({ input: { id: key.id, add: [channel.id] } });
        const headers = { "x-publishable-api-key": key.token };
        const { result: [region] } = await createRegionsWorkflow(container).run({
          input: { regions: [{ name: "Synthetic AU", currency_code: "aud", countries: ["au"] }] },
        });
        const category = await container.resolve(Modules.PRODUCT).createProductCategories({
          name: "Filament", handle: "filament", is_active: true, is_internal: false,
        });
        const { result: products } = await createProductsWorkflow(container).run({
          input: { products: ["PLA", "PETG", "Accessory", "Unavailable PLA"].map(title => ({
            categories: title === "Accessory" ? [] : [{ id: category.id }],
            title,
            status: "published",
            discountable: true,
            sales_channels: [{ id: channel.id }],
            options: [{ title: "Colour", values: ["Black"] }],
            variants: [{ title: "Black", options: { Colour: "Black" }, manage_inventory: title === "Unavailable PLA",
              prices: [{ currency_code: "aud", amount: 20 }] }],
          })) },
        });
        const [a, b, accessory, unavailable] = products.map(product => product.variants![0].id);
        const configKeys = ["FILAMENT_BULK_CATALOG", "FILAMENT_BULK_5_PERCENT", "FILAMENT_BULK_10_PERCENT"] as const;
        const previous = configKeys.map(key => process.env[key]);
        process.env.FILAMENT_BULK_CATALOG = JSON.stringify({ [products[0].id]: [a], [products[1].id]: [b], [products[3].id]: [unavailable] });
        process.env.FILAMENT_BULK_5_PERCENT = "10";
        process.env.FILAMENT_BULK_10_PERCENT = "20";
        try {
          await prepareFilamentBulkPromotions({ container, args: [] });
          const offerUrl = "/store/filament-bulk";
          expect((await api.get(offerUrl, { headers })).data.offer).toBeNull();
          const promotions = container.resolve<IPromotionModuleService>(Modules.PROMOTION);
          const drafts = await promotions.listPromotions({ code: ["FILAMENT-MIX-5", "FILAMENT-MIX-10"] });
          await promotions.updatePromotions({ id: drafts[0].id, status: "active" });
          expect((await api.get(offerUrl, { headers })).data.offer).toBeNull();
          await promotions.updatePromotions({ id: drafts[1].id, status: "active" });
          const catalogueResponse = await api.get("/store/products", {
            headers, params: { id: products.slice(0, 2).map(product => product.id), region_id: region.id,
              fields: "id,title,*variants,*variants.calculated_price,+variants.inventory_quantity,+variants.manage_inventory,*variants.preorder_variant" },
          });
          expect(catalogueResponse.data.products).toHaveLength(2);
          expect(catalogueResponse.data.products[0].variants[0]).toEqual(expect.objectContaining({
            title: "Black", calculated_price: expect.objectContaining({ calculated_amount: 20 }),
          }));
          expect((await api.get(offerUrl, { headers })).data.offer.tiers).toEqual([
            { minimum: 5, discount_percent: 10 }, { minimum: 10, discount_percent: 20 },
          ]);
          const transfer = randomBytes(32).toString("hex");
          const mix = randomBytes(32).toString("hex");
          const { data } = await api.post("/store/shopping-carts", {
            region_id: region.id, mix_digest: hash(mix), transfer_digest: hash(transfer),
          }, { headers });
          const cart = `/store/carts/${data.id}`;
          const mixHeaders = { ...headers, "x-shopping-proof": mix };
          const getCart = async () => (await api.get(cart, {
            headers,
            params: { fields: "+discount_total,+total,+original_item_total,+items.*,+items.discount_total,+items.adjustments.code,+items.adjustments.amount,+items.adjustments.is_tax_inclusive,+items.tax_lines.rate,*promotions" },
          })).data.cart;
          const displayAdjustments = (cart: {
            items: { adjustments?: { code: string; amount: number }[]; discount_total?: number }[];
          }) => cart.items.flatMap(item => (item.adjustments ?? []).map(adjustment => ({
            code: adjustment.code, amount: adjustment.amount, lineDiscount: item.discount_total,
          })));
          const add = (id: string, quantity: number) => api.post(`${cart}/line-items-priced`, { variant_id: id, quantity }, { headers });
          await add(a, 3);
          await add(b, 1);
          await add(accessory, 1);
          expect((await getCart()).discount_total).toBe(0);
          await api.post(cart, { email: "guest@example.invalid" }, { headers });
          const grants = () => db(container)("shopping_cart_grant").where({ cart_id: data.id });
          await grants().update({ expires_at: new Date(Date.now() + 300000) });
          const expiresBefore = (await grants().first()).expires_at;
          // A cancelled reservation must never extend the guest session.
          await expect(confirmOperation(container, {
            id: data.id, channels: [channel.id], operation: randomUUID(), digest: hash(mix),
          })).rejects.toThrow("Could not confirm cart operation");
          expect((await grants().first()).expires_at).toEqual(expiresBefore);
          const selection = { operation: randomUUID(), items: [{ variant_id: b, quantity: 1 }] };
          await Promise.all([1, 2].map(() => api.post(`${cart}/filament-mix`, selection, { headers: mixHeaders })));
          expect(new Date((await grants().first()).expires_at).getTime()).toBeGreaterThan(Date.now() + 3000000);
          const fiveRolls = await getCart();
          expect(fiveRolls.discount_total).toBe(10);
          expect(fiveRolls.original_item_total).toBe(120);
          expect(displayAdjustments(fiveRolls).sort((a, b) => a.amount - b.amount)).toEqual([
            { code: "FILAMENT-MIX-5", amount: 4, lineDiscount: 4 },
            { code: "FILAMENT-MIX-5", amount: 6, lineDiscount: 6 },
          ]);

          await expect(api.post(`${cart}/filament-mix`, { operation: randomUUID(), items: [
            { variant_id: a, quantity: 3 }, { variant_id: accessory, quantity: 2 },
          ] }, { headers: mixHeaders })).rejects.toMatchObject({ response: { status: 400 } });
          await expect(api.post(`${cart}/filament-mix`, { operation: randomUUID(), items: [
            { variant_id: a, quantity: 3 }, { variant_id: unavailable, quantity: 1 },
          ] }, { headers: mixHeaders })).rejects.toMatchObject({ response: { status: 400 } });
          const unchanged = await getCart();
          expect(unchanged.discount_total).toBe(10);
          expect(unchanged.items.find((item: { variant_id: string }) => item.variant_id === a).quantity).toBe(3);
          await api.post(`${cart}/filament-mix`, { operation: randomUUID(), items: [
            { variant_id: a, quantity: 3 }, { variant_id: b, quantity: 1 },
          ] }, { headers: mixHeaders });
          expect((await getCart()).discount_total).toBe(18);
          await api.post(`${cart}/filament-mix`, { operation: randomUUID(), items: [
            { variant_id: b, quantity: 1 },
          ] }, { headers: mixHeaders });
          const bulk = await getCart();
          expect(bulk.items).toHaveLength(3);
          expect(bulk.discount_total).toBe(40);
          expect(bulk.total).toBe(180);
          expect(bulk.original_item_total).toBe(220);
          expect(displayAdjustments(bulk).map(row => row.code)).toEqual([
            "FILAMENT-MIX-10", "FILAMENT-MIX-10",
          ]);
          const line = bulk.items.find((item: { variant_id: string }) => item.variant_id === b);
          await api.post(`${cart}/line-items/${line.id}`, { quantity: 3 }, { headers });
          expect((await getCart()).discount_total).toBe(18);
          const owner = await container.resolve(Modules.CUSTOMER).createCustomers({
            email: "member@example.invalid", has_account: true,
          });
          const req = {
            scope: container, params: { id: data.id }, auth_context: { actor_id: owner.id },
            publishable_key_context: { sales_channel_ids: [channel.id] },
          };
          await attachCustomer({ ...req, headers: { "x-shopping-proof": transfer } } as never, { json: jest.fn() } as never);
          expect((await getCart()).discount_total).toBe(18);
          await addMix({ ...req, headers: {}, validatedBody: {
            operation: randomUUID(), items: [{ variant_id: b, quantity: 1 }],
          } } as never, { json: jest.fn() } as never);
          expect((await getCart()).discount_total).toBe(40);
          const aLine = bulk.items.find((item: { variant_id: string }) => item.variant_id === a);
          await api.delete(`${cart}/line-items/${aLine.id}`, { headers });
          expect((await getCart()).discount_total).toBe(0);

          // Exercise the actual Admin and Store route boundary with fixture identities.
          const configUrl = "/admin/filament-bulk/config";
          await expect(api.get(configUrl)).rejects.toMatchObject({ response: { status: 401 } });
          const buyer = { email: "fixture-config-buyer@example.invalid", password: "isolated-fixture-only-password" };
          const buyerRegistration = await api.post("/auth/customer/emailpass/register", buyer);
          await api.post("/store/customers", { email: buyer.email }, { headers: {
            ...headers, Authorization: `Bearer ${buyerRegistration.data.token}`,
          } });
          const buyerLogin = await api.post("/auth/customer/emailpass", buyer);
          const customerHeaders = { Authorization: `Bearer ${buyerLogin.data.token}` };
          await expect(api.get(configUrl, { headers: customerHeaders }))
            .rejects.toMatchObject({ response: { status: 401 } });
          await expect(api.post(configUrl, { catalog: {}, revision: 0 }, { headers: customerHeaders }))
            .rejects.toMatchObject({ response: { status: 401 } });

          const operator = { email: "fixture-config-admin@example.invalid", password: "isolated-admin-fixture-password" };
          const registration = await api.post("/auth/user/emailpass/register", operator);
          const claims = JSON.parse(Buffer.from(registration.data.token.split(".")[1], "base64url").toString("utf8"));
          await createUserAccountWorkflow(container).run({
            input: { authIdentityId: claims.auth_identity_id, userData: { email: operator.email } },
          });
          const login = await api.post("/auth/user/emailpass", operator);
          const adminHeaders = { Authorization: `Bearer ${login.data.token}` };
          const initial = (await api.get(configUrl, { headers: adminHeaders })).data;
          expect(initial).toEqual({
            source: "environment",
            revision: 0,
            catalog: { [products[0].id]: [a], [products[1].id]: [b], [products[3].id]: [unavailable] },
          });

          await expect(api.post(configUrl, { catalog: { [products[0].id]: [b] }, revision: 0 },
            { headers: adminHeaders })).rejects.toMatchObject({ response: { status: 400 } });
          await expect(api.post(configUrl, { catalog: { [products[2].id]: [accessory] }, revision: 0 },
            { headers: adminHeaders })).rejects.toMatchObject({ response: { status: 400 } });
          const saved = (await api.post(configUrl, {
            catalog: { [products[1].id]: [b] }, revision: 0,
          }, { headers: adminHeaders })).data;
          expect(saved).toEqual({ catalog: { [products[1].id]: [b] }, revision: 1, source: "admin" });
          await expect(api.post(configUrl, { catalog: {}, revision: 0 }, { headers: adminHeaders }))
            .rejects.toMatchObject({ response: { status: 409 } });
          expect((await api.get(offerUrl, { headers })).data.offer).toEqual(expect.objectContaining({
            variant_ids: [b],
            tiers: [{ minimum: 5, discount_percent: 10 }, { minimum: 10, discount_percent: 20 }],
          }));
          await add(a, 6);
          expect((await getCart()).discount_total).toBe(0);
          await add(b, 1);
          expect((await getCart()).discount_total).toBe(10);
          const disabled = (await api.post(configUrl, { catalog: {}, revision: 1 }, { headers: adminHeaders })).data;
          expect(disabled).toEqual({ catalog: {}, revision: 2, source: "admin" });
          expect((await api.get(offerUrl, { headers })).data.offer).toBeNull();
          // Ordinary checkout refresh sees the new config before any payment quote.
          await api.post(cart, { additional_data: { filament_price_review: true } }, { headers });
          expect((await getCart()).discount_total).toBe(0);
          await createPaymentCollectionForCartWorkflow(container).run({ input: { cart_id: data.id } });
          // If a quote was created first, the refresh must not modify its amount or sessions.
          await expect(api.post(cart, { additional_data: { filament_price_review: true } }, { headers }))
            .rejects.toMatchObject({ response: { status: 409 } });

          const ratesUrl = "/admin/filament-bulk/rates";
          const initialRates = { five: 10, ten: 20 };
          const updatedRates = { five: 12.5, ten: 22.5 };
          await expect(api.get(ratesUrl)).rejects.toMatchObject({ response: { status: 401 } });
          await expect(api.post(ratesUrl, { rates: updatedRates, expected: initialRates },
            { headers: customerHeaders })).rejects.toMatchObject({ response: { status: 401 } });
          expect((await api.get(ratesUrl, { headers: adminHeaders })).data)
            .toEqual({ rates: initialRates, active: true });
          await expect(api.post(ratesUrl, { rates: { five: 20, ten: 20 }, expected: initialRates },
            { headers: adminHeaders })).rejects.toMatchObject({ response: { status: 400 } });
          expect((await api.get(ratesUrl, { headers: adminHeaders })).data.rates).toEqual(initialRates);

          const attempts = await Promise.allSettled([1, 2].map(() =>
            api.post(ratesUrl, { rates: updatedRates, expected: initialRates }, { headers: adminHeaders })));
          expect(attempts.filter(result => result.status === "fulfilled")).toHaveLength(1);
          const failed = attempts.find(result => result.status === "rejected");
          expect(failed).toMatchObject({ status: "rejected", reason: { response: { status: 409 } } });
          // Editing rates is independent of catalogue eligibility and activating the offer.
          expect((await api.get(ratesUrl, { headers: adminHeaders })).data)
            .toEqual({ rates: updatedRates, active: true });
          expect((await api.get(offerUrl, { headers })).data.offer).toBeNull();
          await api.post(configUrl, { catalog: { [products[1].id]: [b] }, revision: 2 }, { headers: adminHeaders });
          expect((await api.get(offerUrl, { headers })).data.offer.tiers).toEqual([
            { minimum: 5, discount_percent: 12.5 }, { minimum: 10, discount_percent: 22.5 },
          ]);
          const quoted = (await getCart());
          const fresh = await api.post("/store/shopping-carts", {
            region_id: region.id, mix_digest: hash(randomUUID()), transfer_digest: hash(randomUUID()),
          }, { headers });
          const freshCart = `/store/carts/${fresh.data.id}`;
          await api.post(`${freshCart}/line-items-priced`, { variant_id: b, quantity: 5 }, { headers });
          expect((await api.get(freshCart, { headers, params: { fields: "+discount_total" } })).data.cart.discount_total).toBe(12.5);
          await api.post(`${freshCart}/line-items-priced`, { variant_id: b, quantity: 5 }, { headers });
          expect((await api.get(freshCart, { headers, params: { fields: "+discount_total" } })).data.cart.discount_total).toBe(45);
          expect((await getCart()).total).toBe(quoted.total);
          await api.post(ratesUrl, { rates: initialRates, expected: updatedRates }, { headers: adminHeaders });
        } finally {
          configKeys.forEach((key, index) => {
            if (previous[index] === undefined) delete process.env[key];
            else process.env[key] = previous[index];
          });
        }
      });

      it("migrates disposable data and returns supported product/cart contracts", async () => {
        const container = getContainer();
        const { result: channels } = await createSalesChannelsWorkflow(
          container,
        ).run({
          input: {
            salesChannelsData: [{ name: "Synthetic contract channel" }],
          },
        });
        const { result: keys } = await createApiKeysWorkflow(container).run({
          input: {
            api_keys: [
              {
                title: "Synthetic contract key",
                type: "publishable",
                created_by: "fixture",
              },
            ],
          },
        });
        await linkSalesChannelsToApiKeyWorkflow(container).run({
          input: { id: keys[0].id, add: [channels[0].id] },
        });
        const headers = { "x-publishable-api-key": keys[0].token };
        const { result: regions } = await createRegionsWorkflow(container).run({
          input: {
            regions: [
              {
                name: "Synthetic USD",
                currency_code: "usd",
                countries: ["us"],
              },
            ],
          },
        });
        const { result: products } = await createProductsWorkflow(
          container,
        ).run({
          input: {
            products: [
              {
                title: "Synthetic contract product",
                handle: "synthetic-contract-product",
                status: "published",
                sales_channels: [{ id: channels[0].id }],
                options: [{ title: "Size", values: ["Default"] }],
                variants: [
                  {
                    title: "Default",
                    options: { Size: "Default" },
                    manage_inventory: false,
                    prices: [{ currency_code: "usd", amount: 120 }],
                  },
                ],
              },
            ],
          },
        });
        const productResponse = await api.get(
          `/store/products/${products[0].id}`,
          {
            headers,
            params: {
              region_id: regions[0].id,
              fields:
                "*variants.calculated_price,*variants.prices,*variants.inventory_quantity,*variants.manage_inventory",
            },
          },
        );
        expect(productResponse.status).toBe(200);
        expect(
          productResponse.data.product.variants[0].calculated_price
            .calculated_amount,
        ).toBe(120);
        const cartResponse = await api.post(
          "/store/carts",
          { region_id: regions[0].id, sales_channel_id: channels[0].id },
          { headers },
        );
        const cartId = cartResponse.data.cart.id;
        const added = await api.post(
          `/store/carts/${cartId}/line-items`,
          { variant_id: products[0].variants![0].id, quantity: 2 },
          { headers },
        );
        expect(added.status).toBe(200);
        const link = container.resolve(ContainerRegistrationKeys.LINK);
        const preorderService =
          container.resolve<PreorderModuleService>(PREORDER_MODULE);
        const preorder = await preorderService.createPreorderVariants({
          variant_id: products[0].variants![0].id,
          status: PreorderVariantStatus.ENABLED,
          available_date: new Date("2999-01-01T00:00:00.000Z"),
        });
        await preorderService.createPreorderVariantPrices({
          preorder_variant_id: preorder.id,
          currency_code: "usd",
          amount: 80,
        });
        await link.create({
          [PREORDER_MODULE]: { preorder_variant_id: preorder.id },
          [Modules.PRODUCT]: {
            product_variant_id: products[0].variants![0].id,
          },
        });
        const preorderCart = await api.post(
          "/store/carts",
          { region_id: regions[0].id, sales_channel_id: channels[0].id },
          { headers },
        );
        const preorderCartId = preorderCart.data.cart.id;
        const priced = await api.post(
          `/store/carts/${preorderCartId}/line-items-priced`,
          { variant_id: products[0].variants![0].id, quantity: 2 },
          { headers },
        );
        expect(priced.data.cart.items[0].unit_price).toBe(80);
        expect(priced.data.cart.items[0].metadata.preorder_status).toBe(
          "enabled",
        );
        const cart = await api.get(`/store/carts/${preorderCartId}`, {
          headers,
          params: {
            fields:
              "+items.*,+items.metadata,+items.product,+items.variant,+items.variant.calculated_price,+items.variant.prices,+items.variant.product,+items.variant.product.images,*items.variant.preorder_variant,*items.variant.preorder_variant.prices,+region,*promotions,*shipping_methods,+item_subtotal,+item_total,+item_tax_total,+discount_total,+total,+shipping_subtotal,+shipping_total,+shipping_tax_total,+tax_total,+shipping_address",
          },
        });
        if (process.env.MEDUSA215_RUNTIME_RESULT)
          writeFileSync(
            process.env.MEDUSA215_RUNTIME_RESULT.replace(
              "runtime-responses.json",
              "runtime-cart-diagnostic.json",
            ),
            JSON.stringify(
              { fixtureOnly: true, cart: cart.data.cart },
              null,
              2,
            ),
          );
        expect(cart.status).toBe(200);
        expect(cart.data.cart.items[0].unit_price).toBe(80);
        expect(cart.data.cart.items[0].metadata.preorder_status).toBe(
          "enabled",
        );
        expect(cart.data.cart.items[0].metadata.regular_unit_price).toBe(120);
        expect(cart.data.cart.items[0].variant.preorder_variant.status).toBe(
          "enabled",
        );
        expect(
          cart.data.cart.items[0].variant.preorder_variant.prices[0].amount,
        ).toBe(80);
        const retainedPreorder = await api.get("/store/products", {
          headers,
          params: {
            handle: products[0].handle,
            limit: 1,
            region_id: regions[0].id,
            fields:
              "*variants.calculated_price,*variants.prices,*variants.inventory_quantity,*variants.manage_inventory,*variants.preorder_variant,*variants.preorder_variant.prices,*variants.images,*options,*options.values,*images,*type,*collection,*tags,*bundle,*bundle.items,*bundle.items.product",
          },
        });
        expect(
          retainedPreorder.data.products[0].variants[0].preorder_variant.status,
        ).toBe("enabled");
        expect(
          retainedPreorder.data.products[0].variants[0].preorder_variant
            .prices[0].amount,
        ).toBe(80);
        const bundleService = container.resolve<BundledProductModuleService>(
          BUNDLED_PRODUCT_MODULE,
        );
        const { result: bundleProducts } = await createProductsWorkflow(
          container,
        ).run({
          input: {
            products: [
              {
                title: "Synthetic bundle product",
                handle: "synthetic-bundle-product",
                status: "published",
                sales_channels: [{ id: channels[0].id }],
                options: [{ title: "Size", values: ["Default"] }],
                variants: [
                  {
                    title: "Default",
                    options: { Size: "Default" },
                    manage_inventory: false,
                    prices: [{ currency_code: "usd", amount: 160 }],
                  },
                ],
              },
            ],
          },
        });
        const { result: components } = await createProductsWorkflow(
          container,
        ).run({
          input: {
            products: [
              {
                title: "Synthetic regular component",
                handle: "synthetic-regular-component",
                status: "published",
                sales_channels: [{ id: channels[0].id }],
                options: [{ title: "Size", values: ["Default"] }],
                variants: [
                  {
                    title: "Default",
                    options: { Size: "Default" },
                    manage_inventory: false,
                    prices: [{ currency_code: "usd", amount: 120 }],
                  },
                ],
              },
            ],
          },
        });
        const bundle = await bundleService.createBundles({
          title: "Synthetic bundle",
        });
        const bundleItem = await bundleService.createBundleItems({
          bundle_id: bundle.id,
          quantity: 2,
        });
        await link.create([
          {
            [BUNDLED_PRODUCT_MODULE]: { bundle_id: bundle.id },
            [Modules.PRODUCT]: { product_id: bundleProducts[0].id },
          },
          {
            [BUNDLED_PRODUCT_MODULE]: { bundle_item_id: bundleItem.id },
            [Modules.PRODUCT]: { product_id: components[0].id },
          },
        ]);
        const bundleResponse = await api.get(
          `/store/bundle-products/${bundle.id}`,
          {
            headers,
            params: { region_id: regions[0].id, currency_code: "usd" },
          },
        );
        expect(bundleResponse.data.bundle_product.product.id).toBe(
          bundleProducts[0].id,
        );
        expect(bundleResponse.data.bundle_product.items[0].product.id).toBe(
          components[0].id,
        );
        const containing = await api.get(
          `/store/products/${components[0].id}/bundles`,
          {
            headers,
            params: { region_id: regions[0].id, currency_code: "usd" },
          },
        );
        expect(containing.data.bundles[0].id).toBe(bundle.id);
        const ownLookup = await api.get(
          `/store/products/${bundleProducts[0].id}/bundles`,
          { headers },
        );
        expect(ownLookup.data.bundles).toEqual([]);
        const bundleCart = await api.post(
          "/store/carts",
          { region_id: regions[0].id, sales_channel_id: channels[0].id },
          { headers },
        );
        await api.post(
          `/store/carts/${bundleCart.data.cart.id}/line-item-bundles`,
          {
            bundle_id: bundle.id,
            quantity: 1,
            items: [
              {
                item_id: bundleItem.id,
                variant_id: components[0].variants![0].id,
              },
            ],
          },
          { headers },
        );
        const bundleCartResponse = await api.get(
          `/store/carts/${bundleCart.data.cart.id}`,
          {
            headers,
            params: {
              fields:
                "+items.*,+items.metadata,+items.product,+items.variant,+items.variant.calculated_price,+items.variant.prices,+items.variant.product,+items.variant.product.images,*items.variant.preorder_variant,*items.variant.preorder_variant.prices,+region,*promotions,*shipping_methods,+item_subtotal,+item_total,+item_tax_total,+discount_total,+total,+shipping_subtotal,+shipping_total,+shipping_tax_total,+tax_total,+shipping_address",
            },
          },
        );
        expect(bundleCartResponse.data.cart.items[0].unit_price).toBe(80);
        expect(
          bundleCartResponse.data.cart.items[0].metadata
            .bundle_regular_unit_price,
        ).toBe(120);
        const retainedBundle = await api.get("/store/products", {
          headers,
          params: {
            handle: bundleProducts[0].handle,
            limit: 1,
            region_id: regions[0].id,
            fields:
              "*variants.calculated_price,*variants.prices,*variants.inventory_quantity,*variants.manage_inventory,*variants.preorder_variant,*variants.preorder_variant.prices,*bundle,*bundle.items,*bundle.items.product",
          },
        });
        const linkValue = retainedBundle.data.products[0].bundle;
        const retainedLink = Array.isArray(linkValue)
          ? linkValue[0]
          : linkValue;
        expect(retainedLink.id).toBe(bundle.id);
        expect(retainedLink.items[0].product.id).toBe(components[0].id);
        expect(retainedLink.items[0].product.title).toBe(
          "Synthetic regular component",
        );
        const bundleListing = await api.get("/store/products", {
          headers,
          params: {
            limit: 100,
            region_id: regions[0].id,
            fields:
              "*variants.calculated_price,*variants.prices,*variants.inventory_quantity,*variants.manage_inventory,*tags,*metadata,*bundle",
          },
        });
        expect(
          bundleListing.data.products.some((p: { bundle?: unknown }) =>
            Boolean(p.bundle),
          ),
        ).toBe(true);
        const migrations = await dbConnection.raw(
          "select table_name from information_schema.tables where table_schema='public' and table_name in ('product_option','preorder_variant','bundle')",
        );
        expect(
          migrations.rows.map((row: { table_name: string }) => row.table_name),
        ).toContain("preorder_variant");
        if (process.env.MEDUSA215_RUNTIME_RESULT)
          writeFileSync(
            process.env.MEDUSA215_RUNTIME_RESULT,
            JSON.stringify(
              {
                fixtureOnly: true,
                product: retainedPreorder.data.products[0],
                bundleProduct: retainedBundle.data.products[0],
                bundleListing: bundleListing.data.products,
                cart: cart.data.cart,
                bundle: bundleResponse.data.bundle_product,
                bundleCart: bundleCartResponse.data.cart,
                ownBundleLookup: ownLookup.data.bundles,
                migrationTables: migrations.rows,
              },
              null,
              2,
            ),
          );
      });

      it("keeps separate configurations and validates bundle stock and order totals", async () => {
        const container = getContainer();
        const { result: channels } = await createSalesChannelsWorkflow(
          container,
        ).run({
          input: {
            salesChannelsData: [{ name: "Synthetic contract channel" }],
          },
        });
        const { result: keys } = await createApiKeysWorkflow(container).run({
          input: {
            api_keys: [
              {
                title: "Synthetic contract key",
                type: "publishable",
                created_by: "fixture",
              },
            ],
          },
        });
        await linkSalesChannelsToApiKeyWorkflow(container).run({
          input: { id: keys[0].id, add: [channels[0].id] },
        });
        const headers = { "x-publishable-api-key": keys[0].token };
        const { result: regions } = await createRegionsWorkflow(container).run({
          input: {
            regions: [
              {
                name: "Synthetic AUD",
                currency_code: "aud",
                countries: ["au"],
                payment_providers: ["pp_system_default"],
                automatic_taxes: false,
              },
            ],
          },
        });
        const link = container.resolve(ContainerRegistrationKeys.LINK);
        const bundleService = container.resolve<BundledProductModuleService>(
          BUNDLED_PRODUCT_MODULE,
        );
        const { result: [profile] } = await createShippingProfilesWorkflow(container).run({
          input: { data: [{ name: "Synthetic parcel", type: "default" }] },
        });
        const { result: bundleProducts } = await createProductsWorkflow(
          container,
        ).run({
          input: {
            products: [
              {
                title: "Synthetic choice bundle product",
                handle: "synthetic-choice-bundle-product",
                status: "published",
                sales_channels: [{ id: channels[0].id }],
                options: [{ title: "Size", values: ["Default"] }],
                variants: [
                  {
                    title: "Default",
                    options: { Size: "Default" },
                    manage_inventory: false,
                    prices: [{ currency_code: "aud", amount: 160 }],
                  },
                ],
              },
            ],
          },
        });
        const { result: components } = await createProductsWorkflow(
          container,
        ).run({
          input: {
            products: [
              {
                title: "Synthetic common cloth",
                shipping_profile_id: profile.id,
                handle: "synthetic-bundle-cloth",
                status: "published",
                sales_channels: [{ id: channels[0].id }],
                options: [{ title: "Size", values: ["Default"] }],
                variants: [
                  {
                    title: "Default",
                    options: { Size: "Default" },
                    manage_inventory: true,
                    allow_backorder: false,
                    prices: [{ currency_code: "aud", amount: 120 }],
                  },
                ],
              },
            ],
          },
        });
        const bundle = await bundleService.createBundles({
          title: "Synthetic choice bundle",
        });
        const bundleItem = await bundleService.createBundleItems({
          bundle_id: bundle.id,
          quantity: 2,
        });
        await link.create([
          {
            [BUNDLED_PRODUCT_MODULE]: { bundle_id: bundle.id },
            [Modules.PRODUCT]: { product_id: bundleProducts[0].id },
          },
          {
            [BUNDLED_PRODUCT_MODULE]: { bundle_item_id: bundleItem.id },
            [Modules.PRODUCT]: { product_id: components[0].id },
          },
        ]);
        const { result: spools } = await createProductsWorkflow(container).run({
          input: {
            products: [{
              title: "Synthetic filament",
              shipping_profile_id: profile.id,
              handle: "synthetic-bundle-filament",
              status: "published",
              sales_channels: [{ id: channels[0].id }],
              options: [{ title: "Colour", values: ["Blue", "White"] }],
              variants: ["Blue", "White"].map((colour) => ({
                title: colour,
                sku: `FIXTURE-${colour.toUpperCase()}`,
                options: { Colour: colour },
                manage_inventory: true,
                allow_backorder: false,
                prices: [{ currency_code: "aud", amount: 45 }],
              })),
            }],
          },
        });
        const spoolItem = await bundleService.createBundleItems({
          bundle_id: bundle.id,
          quantity: 1,
        });
        await link.create({
          [BUNDLED_PRODUCT_MODULE]: { bundle_item_id: spoolItem.id },
          [Modules.PRODUCT]: { product_id: spools[0].id },
        });
        const blue = spools[0].variants!.find(({ title }) => title === "Blue")!;
        const white = spools[0].variants!.find(({ title }) => title === "White")!;
        const { result: [stockLocation] } = await createStockLocationsWorkflow(
          container,
        ).run({
          input: { locations: [{ name: "Synthetic AU warehouse" }] },
        });
        await link.create({
          [Modules.SALES_CHANNEL]: { sales_channel_id: channels[0].id },
          [Modules.STOCK_LOCATION]: { stock_location_id: stockLocation.id },
        });
        const fulfillment = container.resolve(Modules.FULFILLMENT);
        const fulfillmentSet = await fulfillment.createFulfillmentSets({
          name: "Synthetic parcel delivery",
          type: "shipping",
          service_zones: [{
            name: "Synthetic AU delivery",
            geo_zones: [{ country_code: "au", type: "country" }],
          }],
        });
        await link.create([
          {
            [Modules.STOCK_LOCATION]: { stock_location_id: stockLocation.id },
            [Modules.FULFILLMENT]: { fulfillment_set_id: fulfillmentSet.id },
          },
          {
            [Modules.STOCK_LOCATION]: { stock_location_id: stockLocation.id },
            [Modules.FULFILLMENT]: { fulfillment_provider_id: "manual_manual" },
          },
        ]);
        const { result: [shipping] } = await createShippingOptionsWorkflow(container).run({
          input: [{
            name: "Synthetic standard shipping",
            price_type: "flat",
            provider_id: "manual_manual",
            service_zone_id: fulfillmentSet.service_zones[0].id,
            shipping_profile_id: profile.id,
            type: { label: "Standard", description: "Fixture delivery", code: "fixture-standard" },
            prices: [{ region_id: regions[0].id, amount: 12 }],
            rules: [
              { attribute: "enabled_in_store", value: "true", operator: "eq" },
              { attribute: "is_return", value: "false", operator: "eq" },
            ],
          }],
        });
        await createPromotionsWorkflow(container).run({
          input: {
            promotionsData: [{
              code: "FIXTURE10",
              status: "active",
              type: "standard",
              application_method: {
                type: "percentage",
                target_type: "items",
                allocation: "each",
                max_quantity: 100,
                value: 10,
              },
            }],
          },
        });
        const variantsForInventory = [
          [components[0].variants![0], 8],
          [blue, 5],
          [white, 4],
        ] as const;
        const query = container.resolve(ContainerRegistrationKeys.QUERY);
        for (const [variant, stockedQuantity] of variantsForInventory) {
          const { data: [row] } = await query.graph({
            entity: "variant",
            fields: ["inventory_items.inventory_item_id"],
            filters: { id: variant.id },
          });
          const inventoryId = row.inventory_items?.[0]?.inventory_item_id;
          if (!inventoryId) throw new Error("Fixture inventory link is missing");
          await createInventoryLevelsWorkflow(container).run({
            input: {
              inventory_levels: [{
                inventory_item_id: inventoryId,
                location_id: stockLocation.id,
                stocked_quantity: stockedQuantity,
              }],
            },
          });
        }
        const cartWithChoices = await api.post(
          "/store/carts",
          {
            region_id: regions[0].id,
            sales_channel_id: channels[0].id,
            email: "checkout@example.invalid",
            shipping_address: { country_code: "au", province: "vic", postal_code: "3000" },
          },
          { headers },
        );
        const selectedCartPath = `/store/carts/${cartWithChoices.data.cart.id}`;
        const addChoice = (variantId: string) => api.post(
          `${selectedCartPath}/line-item-bundles`,
          {
            bundle_id: bundle.id,
            quantity: 1,
            items: [
              { item_id: bundleItem.id, variant_id: components[0].variants![0].id },
              { item_id: spoolItem.id, variant_id: variantId },
            ],
          },
          { headers },
        );
        const readLines = async () => (await api.get(selectedCartPath, {
          headers, params: { fields: "+items.*,+items.metadata,+items.variant.*" },
        })).data.cart.items as Array<{
          id: string;
          variant_id: string;
          variant: { sku: string };
          quantity: number;
          metadata: { bundle_key: string; bundle_item_id: string; bundle_quantity: number };
        }>;
        await addChoice(blue.id);
        await addChoice(white.id);
        await api.post(
          `${selectedCartPath}/shipping-methods`,
          { option_id: shipping.id },
          { headers },
        );
        await api.post(`${selectedCartPath}/promotions`, { promo_codes: ["FIXTURE10"] }, { headers });
        await createPaymentCollectionForCartWorkflow(container).run({
          input: { cart_id: cartWithChoices.data.cart.id },
        });
        const readCartTotals = async () => {
          const { data: { cart } } = await api.get(selectedCartPath, {
            headers,
            params: { fields: "+item_subtotal,+discount_total,+shipping_total,+total,+currency_code,+payment_collection.amount" },
          });
          return {
            subtotal: cart.item_subtotal,
            discount: cart.discount_total,
            shipping: cart.shipping_total,
            total: cart.total,
            currency: cart.currency_code,
            paymentAmount: cart.payment_collection?.amount,
          };
        };
        const checkTotal = async (kits: number) => {
          const subtotal = kits * 160;
          const discount = subtotal * 0.1;
          const total = subtotal - discount + 12;
          expect(await readCartTotals()).toEqual({
            subtotal, discount, total, shipping: 12, currency: "aud", paymentAmount: total,
          });
        };
        await checkTotal(2);
        const before = await readLines();
        expect(before).toHaveLength(4);
        const blueKey = before.find(({ variant_id }) => variant_id === blue.id)!.metadata.bundle_key;
        const whiteKey = before.find(({ variant_id }) => variant_id === white.id)!.metadata.bundle_key;
        expect(blueKey).not.toBe(whiteKey);
        await addChoice(white.id);
        const after = await readLines();
        await checkTotal(3);
        expect(after.map(({ id }) => id).sort()).toEqual(before.map(({ id }) => id).sort());
        for (const [key, variant, sku, quantity] of [
          [blueKey, blue.id, "FIXTURE-BLUE", 1],
          [whiteKey, white.id, "FIXTURE-WHITE", 2],
        ] as const) {
          const group = after.filter(({ metadata }) => metadata.bundle_key === key);
          expect(group).toHaveLength(2);
          expect(group.every(({ metadata }) => metadata.bundle_quantity === quantity)).toBe(true);
          expect(group.find(({ metadata }) => metadata.bundle_item_id === bundleItem.id))
            .toMatchObject({ variant_id: components[0].variants![0].id, quantity: quantity * 2 });
          expect(group.find(({ metadata }) => metadata.bundle_item_id === spoolItem.id))
            .toMatchObject({ variant_id: variant, variant: { sku }, quantity });
        }
        const updateChoice = (quantity: number) => api.put(
          `${selectedCartPath}/line-item-bundles/${whiteKey}`,
          { quantity },
          { headers },
        );
        await updateChoice(3);
        const atCapacity = await readLines();
        await checkTotal(4);
        expect(atCapacity.filter(({ metadata }) => metadata.bundle_key === whiteKey)
          .map(({ quantity }) => quantity).sort((a, b) => a - b)).toEqual([3, 6]);

        const snapshot = () => readLines().then((lines) =>
          [...lines].sort((a, b) => a.id.localeCompare(b.id)));
        const beforeShortage = await snapshot();
        await expect(addChoice(white.id)).rejects.toMatchObject({
          response: { data: { code: "insufficient_inventory" } },
        });
        expect(await snapshot()).toEqual(beforeShortage);
        await checkTotal(4);
        await expect(updateChoice(4)).rejects.toMatchObject({
          response: { data: { code: "insufficient_inventory" } },
        });
        expect(await snapshot()).toEqual(beforeShortage);
        await checkTotal(4);

        // A recoverable checkout error must not leave this cart stuck.
        const cartId = cartWithChoices.data.cart.id;
        const complete = () =>
          api.post(`${selectedCartPath}/complete-preorder`, {}, { headers });
        const orderLinks = async () =>
          (await dbConnection.raw(
            "select order_id from order_cart where cart_id = ? and deleted_at is null",
            [cartId],
          )).rows;
        await expect(complete()).rejects.toMatchObject({
          response: { status: 400, data: { message: expect.stringMatching(/payment sessions/i) } },
        });
        expect(await orderLinks()).toHaveLength(0);

        // Medusa's built-in test provider: no external payment service.
        const { data: { cart } } = await api.get(selectedCartPath, { headers });
        const collectionId = cart.payment_collection.id;
        await api.post(
          `/store/payment-collections/${collectionId}/payment-sessions`,
          { provider_id: "pp_system_default" },
          { headers },
        );

        const [first, retry] = await Promise.all([complete(), complete()]);
        const orderId = first.data.order.id;
        expect(orderId).toMatch(/^order_/);
        expect(retry.data.order.id).toBe(orderId);
        expect((await complete()).data.order.id).toBe(orderId);
        expect(await orderLinks()).toEqual([{ order_id: orderId }]);
        // Both the receipt Store projection and the notification graph can
        // identify previously applied promotions after the cart becomes an order.
        const adjustmentFields = [
          "items.adjustments.code", "items.adjustments.amount",
          "items.adjustments.is_tax_inclusive", "items.tax_lines.rate",
        ];
        const savedOrderPath = `/store/orders/${orderId}`;
        await expect(api.get(savedOrderPath, { headers })).rejects.toMatchObject({
          response: { status: 404 },
        });
        const oldAccessSecret = process.env.ORDER_ACCESS_TOKEN_SECRET;
        const accessSecret = randomBytes(32).toString("hex");
        process.env.ORDER_ACCESS_TOKEN_SECRET = accessSecret;
        try {
          const savedOrder = await api.get(savedOrderPath, {
            headers: {
              ...headers,
              "x-order-access-token": createOrderAccessToken({ orderId, secret: accessSecret }),
            },
            params: { fields: ["id", "discount_total", "original_item_total", "*items", ...adjustmentFields].join(",") },
          });
          expect(savedOrder.data.order.discount_total).toBe(64);
          expect(savedOrder.data.order.original_item_total).toBe(640);
          expect(savedOrder.data.order.items[0].adjustments).toEqual(expect.arrayContaining([
            expect.objectContaining({ code: "FIXTURE10", amount: expect.any(Number) }),
          ]));
        } finally {
          if (oldAccessSecret === undefined) delete process.env.ORDER_ACCESS_TOKEN_SECRET;
          else process.env.ORDER_ACCESS_TOKEN_SECRET = oldAccessSecret;
        }
        const receiptGraph = await container.resolve("query").graph({
          entity: "order",
          fields: ["id", "discount_total", "original_item_total", "original_shipping_total",
            "credit_line_total", "items.id", ...adjustmentFields],
          filters: { id: orderId },
        });
        expect(receiptGraph.data[0].items?.[0]?.adjustments).toEqual(expect.arrayContaining([
          expect.objectContaining({ code: "FIXTURE10" }),
        ]));
        const payments = await dbConnection.raw(
          "select id from payment where payment_collection_id = ? and deleted_at is null",
          [collectionId],
        );
        expect(payments.rows).toHaveLength(1);
      });
    },
  });
  afterAll(() => rmSync(fixture, { recursive: true, force: true }));
} else {
  describe.skip("Medusa 2.15 local contract fixture", () => {
    it("requires explicit isolated fixture environment", () => {});
  });
}
