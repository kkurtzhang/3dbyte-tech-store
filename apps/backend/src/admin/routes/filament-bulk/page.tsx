import { defineRouteConfig } from "@medusajs/admin-sdk";
import { TagSolid } from "@medusajs/icons";
import { Badge, Button, Container, Heading, Text, toast, usePrompt } from "@medusajs/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import {
  catalogueLimitError,
  catalogueSize,
  mergeVariantSelection,
  removeEligibleProduct,
  responseStatus,
  sameSelection,
  updateVariantSelection,
} from "../../lib/filament-bulk-selection";
import { ProductSearch } from "./product-search";
import {
  configQuery,
  filamentCategoryQuery,
  getFilamentCategoryIds,
  getFilamentConfig,
  getSelectedProductLabels,
  saveFilamentConfig,
} from "./queries";
import { DiscountRates } from "./rates";
import { VariantPicker } from "./variant-picker";
import type { FilamentBulkConfig } from "../../lib/filament-bulk-selection";
import type { ChosenProduct } from "./product-search";

function EligibilityEditor({ initial }: { initial: FilamentBulkConfig }) {
  const queryClient = useQueryClient();
  const prompt = usePrompt();
  const [baseline, setBaseline] = useState(initial);
  const [draft, setDraft] = useState(initial.catalog);
  const [focusedProduct, setFocusedProduct] = useState<ChosenProduct | null>(null);
  const [conflict, setConflict] = useState(false);
  const [error, setError] = useState("");
  const [selectionBusy, setSelectionBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const pendingWrite = useRef(false);
  const dirty = !sameSelection(draft, baseline.catalog);
  const total = catalogueSize(draft);
  const limitError = catalogueLimitError(draft);
  const productIds = Object.keys(draft).sort();

  const labels = useQuery({
    queryKey: ["filament-bulk-selected-product-labels", productIds],
    queryFn: () => getSelectedProductLabels(productIds),
    enabled: productIds.length > 0 && !limitError,
    retry: false,
  });
  const categories = useQuery({
    queryKey: filamentCategoryQuery,
    queryFn: getFilamentCategoryIds,
    staleTime: 30_000,
    retry: false,
  });
  const labelsById = new Map(labels.data?.map((product) => [product.id, product]));
  const selectedProductDetails = focusedProduct && labelsById.get(focusedProduct.id);
  const canAddVariant = !!(focusedProduct?.eligibleFromSearch || (
    selectedProductDetails &&
    selectedProductDetails.discountable &&
    selectedProductDetails.status === "published" &&
    selectedProductDetails.categories?.some((category) => categories.data?.includes(category.id))
  ));
  const mutation = useMutation({ mutationFn: saveFilamentConfig, retry: false });
  const locked = saving || refreshing;
  const actionLocked = locked || selectionBusy;

  useEffect(() => {
    if (!dirty) return;
    const confirmLeave = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      // Older browsers require this in addition to preventDefault.
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", confirmLeave);
    return () => window.removeEventListener("beforeunload", confirmLeave);
  }, [dirty]);

  function receive(value: FilamentBulkConfig) {
    setBaseline(value);
    setDraft(value.catalog);
    setConflict(false);
    setError("");
    queryClient.setQueryData(configQuery, value);
  }

  async function save() {
    if (!dirty || limitError || conflict || actionLocked || pendingWrite.current) return;
    pendingWrite.current = true;
    try {
      if (!total && !(await prompt({
        title: "Remove all eligible filaments?",
        description: "This will stop both Mix & Match offers until you save eligible variants again. The discount percentages stay unchanged.",
        confirmText: "Remove all and save",
        cancelText: "Keep editing",
      }))) return;

      setSaving(true);
      setError("");
      receive(await mutation.mutateAsync({ catalog: draft, revision: baseline.revision }));
      toast.success("Filament eligibility saved.");
    } catch (cause) {
      const status = responseStatus(cause);
      if (status === 409) {
        setConflict(true);
        setError("Someone changed this selection after you opened it. Your draft has not been saved. Reload the saved selection before making changes again.");
      } else if (status === 400 || status === 422) {
        setError("Some selections can no longer be saved. Check that the products are published and in Filament, and that the variants aren’t preorders. Your changes are still here.");
      } else {
        setError("Couldn’t save filament eligibility. Your changes are still here.");
      }
    } finally {
      pendingWrite.current = false;
      setSaving(false);
    }
  }

  async function reloadSaved() {
    if (actionLocked || pendingWrite.current) return;
    pendingWrite.current = true;
    try {
      if (dirty && !(await prompt({
        title: "Discard unsaved edits?",
        description: "Load the latest saved selection and discard the edits on this page.",
        confirmText: "Reload saved selection",
        cancelText: "Keep editing",
      }))) return;
      setRefreshing(true);
      receive(await getFilamentConfig());
    } catch {
      setError("Couldn’t reload the saved selection. Your edits are still here.");
    } finally {
      pendingWrite.current = false;
      setRefreshing(false);
    }
  }

  return (
    <div className="space-y-5">
      <Container className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 space-y-1">
            <Heading level="h1">Eligible filaments</Heading>
            <Text size="small" className="text-ui-fg-subtle">
              Choose which exact variants count toward the 5- and 10-roll Mix &amp; Match offers.
              The discount rates can be edited separately below.
            </Text>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" size="small" disabled={actionLocked} isLoading={refreshing} onClick={() => void reloadSaved()}>
              Reload saved selection
            </Button>
            <Button type="button" size="small" disabled={!dirty || !!limitError || conflict || actionLocked} isLoading={saving} onClick={() => void save()}>
              Save eligibility
            </Button>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2" aria-live="polite">
          <Badge size="small" color={dirty ? "orange" : "grey"}>{dirty ? "Unsaved changes" : "Saved selection"}</Badge>
          <Text size="small">{total} variants across {productIds.length} products</Text>
        </div>
        {baseline.source === "environment" && (
          <Text size="small" className="text-ui-fg-subtle">
            This starts with your existing storefront configuration. Saving edits manages this list from Admin going forward.
          </Text>
        )}
        {limitError && <Text role="alert" size="small" className="text-ui-fg-error">{limitError}</Text>}
        {error && <Text role="alert" size="small" className="text-ui-fg-error">{error}</Text>}
      </Container>

      <div className="grid items-start gap-4 xl:grid-cols-2">
        <Container className="min-w-0 space-y-4">
          <ProductSearch
            disabled={actionLocked}
            selectedProduct={focusedProduct}
            onChoose={setFocusedProduct}
          />
          {focusedProduct && (
            <VariantPicker
              key={focusedProduct.id}
              productId={focusedProduct.id}
              title={focusedProduct.title}
              selected={draft[focusedProduct.id] ?? []}
              disabled={locked}
              canAdd={canAddVariant}
              onBusy={setSelectionBusy}
              onToggle={(productId, variantId, selected) => {
                setDraft((previous) => updateVariantSelection(previous, productId, variantId, selected));
              }}
              onSelectAll={(productId, ids) => {
                setDraft((previous) => mergeVariantSelection(previous, productId, ids));
              }}
            />
          )}
        </Container>

        <Container className="min-w-0 space-y-3">
          <Heading level="h2">Selected products</Heading>
          <Text size="small" className="text-ui-fg-subtle">Selections stay here as you search. Removing a product removes all its variants from this draft.</Text>
          {!productIds.length && <Text size="small">No variants selected.</Text>}
          {labels.isError && (
            <Text size="small" role="status" className="text-ui-fg-subtle">Some product names couldn’t be loaded. You can still remove these selections.</Text>
          )}
          <ul className="divide-y divide-ui-border-base">
            {productIds.map((id) => {
              const title = labelsById.get(id)?.title ?? (focusedProduct?.id === id ? focusedProduct.title : id);
              return (
                <li key={id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <div className="min-w-0">
                    <Text size="small" className="break-all">{title}</Text>
                    <Text size="small" className="text-ui-fg-subtle">{draft[id]?.length} variants selected</Text>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button size="small" type="button" variant="secondary" disabled={actionLocked} aria-label={`Edit variants for ${title}`} onClick={() => setFocusedProduct({ id, title })}>
                      Edit variants
                    </Button>
                    <Button
                      size="small"
                      type="button"
                      variant="transparent"
                      disabled={actionLocked}
                      aria-label={`Remove ${title} from selection`}
                      onClick={() => setDraft((previous) => removeEligibleProduct(previous, id))}
                    >
                      Remove
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        </Container>
      </div>
    </div>
  );
}

function FilamentBulkPage() {
  const config = useQuery({
    queryKey: configQuery,
    queryFn: getFilamentConfig,
    staleTime: Infinity,
    retry: false,
  });

  return (
    <div className="space-y-5">
      {config.data ? <EligibilityEditor initial={config.data} /> : (
        <Container className="space-y-3">
          <Heading level="h1">Eligible filaments</Heading>
          {config.isError ? (
            <>
              <Text role="alert">Couldn’t load the saved selection.</Text>
              <Button type="button" size="small" variant="secondary" onClick={() => void config.refetch()}>Retry</Button>
            </>
          ) : <Text role="status">Loading saved selection…</Text>}
        </Container>
      )}
      <DiscountRates />
    </div>
  );
}

export const config = defineRouteConfig({ label: "Eligible filaments", icon: TagSolid });
export const handle = { breadcrumb: () => "Eligible filaments" };
export default FilamentBulkPage;
