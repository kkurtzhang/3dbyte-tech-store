import { Badge, Button, Checkbox, Heading, Text } from "@medusajs/ui";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import {
  getAllEligibleVariants,
  getFilamentVariants,
  isEligibleVariant,
  variantPageSize,
} from "./queries";

export function VariantPicker({
  productId,
  title,
  selected,
  disabled,
  canAdd,
  onBusy,
  onToggle,
  onSelectAll,
}: {
  productId: string;
  title: string;
  selected: readonly string[];
  disabled: boolean;
  canAdd: boolean;
  onBusy: (busy: boolean) => void;
  onToggle: (productId: string, variantId: string, checked: boolean) => void;
  onSelectAll: (productId: string, variantIds: readonly string[]) => void;
}) {
  const [page, setPage] = useState(0);
  const [addingAll, setAddingAll] = useState(false);
  const [selectAllError, setSelectAllError] = useState("");
  const variants = useQuery({
    queryKey: ["filament-bulk-variants", productId, page],
    queryFn: () => getFilamentVariants(productId, page * variantPageSize),
    staleTime: 0,
    retry: false,
  });

  async function selectAll() {
    if (disabled || !canAdd || addingAll) return;
    setSelectAllError("");
    setAddingAll(true);
    onBusy(true);
    try {
      const allEligible = await getAllEligibleVariants(productId);
      if (allEligible.length === 0) {
        setSelectAllError("No current eligible variants were found.");
        return;
      }
      onSelectAll(productId, allEligible);
    } catch {
      setSelectAllError("Couldn’t select all eligible variants. Try selecting them individually.");
    } finally {
      setAddingAll(false);
      onBusy(false);
    }
  }

  return (
    <section aria-label={`Variants for ${title}`} className="min-w-0 rounded-lg border border-ui-border-base p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <Heading level="h3" className="break-words">{title}</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            {selected.length} selected. Variants added to this product later won’t join automatically.
          </Text>
        </div>
        <Button
          type="button"
          variant="secondary"
          size="small"
          isLoading={addingAll}
          disabled={disabled || !canAdd || variants.isPending || variants.isError || addingAll || !variants.data?.count}
          onClick={() => void selectAll()}
        >
          Select all current eligible variants
        </Button>
      </div>

      {!canAdd && <Text size="small" className="mt-3 text-ui-fg-subtle">Only removal is available until this product can be confirmed eligible.</Text>}
      {selectAllError && <Text role="alert" size="small" className="mt-3 text-ui-fg-error">{selectAllError}</Text>}
      {variants.isPending && <Text role="status" className="mt-3 text-ui-fg-subtle" size="small">Loading variants…</Text>}
      {variants.isError && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Text role="alert" size="small">Couldn’t load variants.</Text>
          <Button type="button" variant="secondary" size="small" onClick={() => void variants.refetch()}>Retry</Button>
        </div>
      )}
      {variants.data?.count === 0 && <Text className="mt-3 text-ui-fg-subtle" size="small">No variants found.</Text>}

      {variants.data && variants.data.count > 0 && (
        <>
          <ul className="mt-3 divide-y divide-ui-border-base">
            {variants.data.variants.map((variant) => {
              const label = variant.title || variant.sku || "Untitled variant";
              const id = `filament-eligible-${variant.id}`;
              const checked = selected.includes(variant.id);
              const eligible = isEligibleVariant(variant);
              return (
                <li key={variant.id} className="flex items-start gap-3 py-2">
                  <Checkbox
                    id={id}
                    checked={checked}
                    disabled={disabled || addingAll || ((!canAdd || !eligible) && !checked)}
                    onCheckedChange={(value) => onToggle(productId, variant.id, value === true)}
                  />
                  <div className="min-w-0">
                    <label htmlFor={id} className="block break-words text-sm font-medium">{label}</label>
                    {variant.sku && variant.sku !== label && (
                      <Text size="small" className="break-all text-ui-fg-subtle">SKU: {variant.sku}</Text>
                    )}
                    {!eligible && <Badge size="small" color="grey">Preorder · not eligible</Badge>}
                  </div>
                </li>
              );
            })}
          </ul>
          {variants.data.count > variantPageSize && (
            <nav aria-label="Variant pages" className="mt-3 flex flex-wrap items-center gap-2">
              <Button type="button" size="small" variant="secondary" disabled={page === 0 || addingAll} onClick={() => setPage(page - 1)}>Previous variants</Button>
              <Button type="button" size="small" variant="secondary" disabled={(page + 1) * variantPageSize >= variants.data.count || addingAll} onClick={() => setPage(page + 1)}>Next variants</Button>
            </nav>
          )}
        </>
      )}
    </section>
  );
}
