const { test, expect } = require("@playwright/test");

const pla = { id: "prod_pla", title: "PLA Basic", status: "published", discountable: true, categories: [{ id: "cat_filament" }] };
const petg = { id: "prod_petg", title: "PETG", status: "published", discountable: true, categories: [{ id: "cat_matte" }] };
const discontinued = { id: "prod_old", title: "Discontinued filament", status: "draft", discountable: true, categories: [] };
const plaVariants = [
  { id: "red_refill", title: "Red refill", sku: "PLA-R-R" },
  { id: "blue_spool", title: "Blue spool", sku: "PLA-B-S" },
  { id: "gold_preorder", title: "Gold spool", preorder_variant: { status: "enabled" } },
];
const save = page => page.getByRole("button", { name: "Save eligibility", exact: true });
const picker = (page, title) => page.getByRole("region", { name: `Variants for ${title}`, exact: true });

async function installCatalogue(page, { conflict = false, rateConflict = false, rateMode = "active" } = {}) {
  let value = { catalog: { [pla.id]: ["red_refill"] }, revision: 0, source: "environment" };
  const writes = [];
  const rateWrites = [];
  let savedRates = { five: 10, ten: 20 };
  await page.route("**/*", route => new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort());
  await page.route(url => url.pathname.startsWith("/admin/"), async route => {
    const request = route.request();
    const url = new URL(request.url());
    const parameters = url.searchParams;
    const json = value => route.fulfill({ json: value });
    if (url.pathname === "/admin/filament-bulk/rates") {
      if (rateMode === "offline") return route.fulfill({ status: 503, json: {} });
      const active = rateMode === "active";
      if (request.method() === "GET") return json({ rates: rateMode === "uninitialized" ? null : savedRates, active });
      const payload = request.postDataJSON();
      rateWrites.push(payload);
      if (rateConflict) {
        savedRates = { five: 11, ten: 21 };
        return route.fulfill({ status: 409, json: { message: "rate changed" } });
      }
      savedRates = payload.rates;
      return json({ rates: savedRates, active });
    }
    if (url.pathname === "/admin/filament-bulk/config") {
      if (request.method() === "GET") return json(value);
      const payload = request.postDataJSON();
      writes.push(payload);
      if (conflict) {
        value = { catalog: { [petg.id]: ["clear"] }, revision: 1, source: "admin" };
        return route.fulfill({ status: 409, json: { message: "revision stale" } });
      }
      value = { catalog: payload.catalog, revision: value.revision + 1, source: "admin" };
      return json(value);
    }
    if (url.pathname === "/admin/product-categories") {
      const nodes = [
        { id: "cat_filament", handle: "filament", parent_category_id: null },
        { id: "cat_matte", handle: "matte", parent_category_id: "cat_filament" },
      ].map(node => ({ ...node, is_active: true, is_internal: false }));
      return json({ product_categories: nodes, count: nodes.length });
    }
    if (url.pathname === "/admin/products") {
      if (parameters.has("id[0]") || parameters.has("id[]") || parameters.has("id")) {
        return json({ products: [pla, petg, discontinued], count: 3 });
      }
      expect(url.search).toContain("cat_filament");
      expect(url.search).toContain("cat_matte");
      expect(url.search).toContain("published");
      const search = parameters.get("q")?.toLowerCase() || "";
      const products = [pla, petg].filter(product => product.title.toLowerCase().includes(search));
      return json({ products, count: products.length });
    }
    if (url.pathname === `/admin/products/${pla.id}/variants`) {
      return json({ variants: plaVariants, count: plaVariants.length });
    }
    if (url.pathname === `/admin/products/${petg.id}/variants`) {
      const offset = Number(parameters.get("offset"));
      const variants = Array.from({ length: 51 }, (_, index) => ({
        id: index === 0 ? "clear" : `petg_${String(index).padStart(2, "0")}`,
        title: index === 50 ? "Blue refill, last page" : `PETG colour ${index}`,
        ...(index === 49 && { preorder_variant: { status: "enabled" } }),
      }));
      return json({ variants: variants.slice(offset, offset + Number(parameters.get("limit"))), count: variants.length });
    }
    return route.fulfill({ status: 404 });
  });
  return { writes, rateWrites };
}

test("edits exact variants across searches and pages and writes only on explicit save", async ({ page }) => {
  const { writes } = await installCatalogue(page);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Eligible filaments" })).toBeVisible();
  await expect(save(page)).toBeDisabled();
  expect(writes).toEqual([]);

  await page.getByRole("button", { name: "Choose variants for PLA Basic" }).click();
  await expect(picker(page, "PLA Basic").getByRole("checkbox", { name: "Red refill" })).toBeChecked();
  await expect(picker(page, "PLA Basic").getByRole("checkbox", { name: "Gold spool" })).toBeDisabled();
  await picker(page, "PLA Basic").getByRole("checkbox", { name: "Blue spool" }).check();

  await page.getByLabel("Product name").fill("petg");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByRole("button", { name: "Choose variants for PLA Basic" })).toHaveCount(0);
  await page.getByRole("button", { name: "Choose variants for PETG" }).click();
  await picker(page, "PETG").getByRole("button", { name: "Next variants" }).click();
  await expect(picker(page, "PETG").getByRole("checkbox", { name: "Blue refill, last page" })).toBeVisible();
  await picker(page, "PETG").getByRole("button", { name: "Select all current eligible variants" }).click();
  await expect(page.getByText("52 variants across 2 products")).toBeVisible();
  expect(writes).toEqual([]);

  await save(page).click();
  await expect(page.getByText("Filament eligibility saved.")).toBeVisible();
  expect(writes).toHaveLength(1);
  expect(writes[0].revision).toBe(0);
  expect(writes[0].catalog.prod_pla).toEqual(["blue_spool", "red_refill"]);
  expect(writes[0].catalog.prod_petg).toHaveLength(50);
  expect(writes[0].catalog.prod_petg).toContain("petg_50");
  expect(writes[0].catalog.prod_petg).not.toContain("petg_49");
  await expect(save(page)).toBeDisabled();
});

test("cancels removing all without writing and can then explicitly save an empty selection", async ({ page }) => {
  const { writes } = await installCatalogue(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Remove PLA Basic from selection" }).click();
  await save(page).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog.getByText("Remove all eligible filaments?")).toBeVisible();
  await dialog.getByRole("button", { name: "Keep editing", exact: true }).click();
  expect(writes).toEqual([]);
  await save(page).click();
  await dialog.getByRole("button", { name: "Remove all and save", exact: true }).click();
  await expect(page.getByText("Filament eligibility saved.")).toBeVisible();
  expect(writes).toEqual([{ catalog: {}, revision: 0 }]);
});

test("preserves local edits on conflict and reloads only after confirmation", async ({ page }) => {
  const { writes } = await installCatalogue(page, { conflict: true });
  await page.goto("/");
  await page.getByRole("button", { name: "Choose variants for PLA Basic" }).click();
  await picker(page, "PLA Basic").getByRole("checkbox", { name: "Blue spool" }).check();
  await save(page).click();
  await expect(page.getByRole("alert")).toContainText("Your draft has not been saved");
  await expect(picker(page, "PLA Basic").getByRole("checkbox", { name: "Blue spool" })).toBeChecked();
  await expect(save(page)).toBeDisabled();
  expect(writes).toEqual([{ catalog: { [pla.id]: ["blue_spool", "red_refill"] }, revision: 0 }]);

  await page.getByRole("button", { name: "Reload saved selection", exact: true }).click();
  const dialog = page.getByRole("alertdialog");
  await dialog.getByRole("button", { name: "Keep editing", exact: true }).click();
  await expect(picker(page, "PLA Basic").getByRole("checkbox", { name: "Blue spool" })).toBeChecked();
  await page.getByRole("button", { name: "Reload saved selection", exact: true }).click();
  await dialog.getByRole("button", { name: "Reload saved selection", exact: true }).click();
  await expect(page.getByRole("button", { name: "Edit variants for PETG" })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(writes).toHaveLength(1);
});

const rateSave = page => page.getByRole("button", { name: "Save discount rates", exact: true });
const fiveRate = page => page.getByLabel("5-roll discount (%)", { exact: true });
const tenRate = page => page.getByLabel("10-roll discount (%)", { exact: true });

test("uses saved rates and saves valid edits without touching catalogue", async ({ page }) => {
  const { writes, rateWrites } = await installCatalogue(page);
  await page.goto("/");
  await expect(fiveRate(page)).toHaveValue("10");
  await expect(tenRate(page)).toHaveValue("20");
  await expect(rateSave(page)).toBeDisabled();

  await fiveRate(page).fill("20");
  await expect(rateSave(page)).toBeDisabled();
  await expect(fiveRate(page)).toHaveAttribute("aria-invalid", "true");
  await fiveRate(page).fill("12.50");
  await tenRate(page).fill("25.25");
  await expect(page.getByText("After saving: 12.5% off 5 rolls, 25.25% off 10 rolls.")).toBeVisible();
  expect(rateWrites).toEqual([]);
  await rateSave(page).click();
  await expect(page.getByText("Discount rates saved.")).toBeVisible();
  await expect(rateSave(page)).toBeDisabled();
  expect(rateWrites).toEqual([{ rates: { five: 12.5, ten: 25.25 }, expected: { five: 10, ten: 20 } }]);
  expect(writes).toEqual([]);
});

test("retains unsaved rates on a conflict until explicitly reloaded", async ({ page }) => {
  const { rateWrites } = await installCatalogue(page, { rateConflict: true });
  await page.goto("/");
  await fiveRate(page).fill("12.5");
  await rateSave(page).click();
  await expect(page.getByRole("alert")).toContainText("Your edits are still here.");
  await expect(fiveRate(page)).toHaveValue("12.5");
  await expect(rateSave(page)).toBeDisabled();
  await page.getByRole("button", { name: "Reload saved rates", exact: true }).click();
  const dialog = page.getByRole("alertdialog");
  await dialog.getByRole("button", { name: "Reload saved rates", exact: true }).click();
  await expect(fiveRate(page)).toHaveValue("11");
  await expect(tenRate(page)).toHaveValue("21");
  expect(rateWrites).toHaveLength(1);
});

test("uninitialized rates cannot be edited and don't block eligibility", async ({ page }) => {
  const { rateWrites } = await installCatalogue(page, { rateMode: "uninitialized" });
  await page.goto("/");
  await expect(page.getByText("Rates aren’t available to edit.", { exact: false })).toBeVisible();
  await expect(rateSave(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Choose variants for PLA Basic" }).click();
  await picker(page, "PLA Basic").getByRole("checkbox", { name: "Blue spool" }).check();
  await expect(save(page)).toBeEnabled();
  expect(rateWrites).toEqual([]);
});

test("initialized inactive promotions can be updated without sending any activation request", async ({ page }) => {
  const { rateWrites } = await installCatalogue(page, { rateMode: "inactive" });
  await page.goto("/");
  await expect(page.getByText("One or both promotions are inactive.", { exact: false })).toBeVisible();
  await fiveRate(page).fill("9.50");
  await rateSave(page).click();
  await expect(page.getByText("Discount rates saved.")).toBeVisible();
  await expect(page.getByText("One or both promotions are inactive.", { exact: false })).toBeVisible();
  expect(rateWrites).toEqual([{ rates: { five: 9.5, ten: 20 }, expected: { five: 10, ten: 20 } }]);
});
