import { Button, Heading, Input, Label, Text } from "@medusajs/ui";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import { filamentCategoryQuery, getFilamentCategoryIds, searchFilamentProducts, searchPageSize } from "./queries";

export type ChosenProduct = { id: string; title: string; eligibleFromSearch?: boolean };

export function ProductSearch({
  disabled,
  selectedProduct,
  onChoose,
}: {
  disabled: boolean;
  selectedProduct: ChosenProduct | null;
  onChoose: (product: ChosenProduct) => void;
}) {
  const [input, setInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const categories = useQuery({
    queryKey: filamentCategoryQuery,
    queryFn: getFilamentCategoryIds,
    staleTime: 30_000,
    retry: false,
  });
  const products = useQuery({
    queryKey: ["filament-bulk-product-search", categories.data, search, page],
    queryFn: () => searchFilamentProducts(categories.data ?? [], search, page * searchPageSize),
    enabled: !!categories.data?.length,
    retry: false,
  });
  const count = products.data?.count ?? 0;

  return (
    <section aria-label="Find filaments" className="min-w-0 space-y-3">
      <Heading level="h2">Find filaments</Heading>
      <Text size="small" className="text-ui-fg-subtle">
        Search published, discountable products in the active public Filament category and its subcategories.
      </Text>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setPage(0);
          setSearch(input.trim());
        }}
        className="flex flex-wrap items-end gap-2"
      >
        <div className="min-w-0 flex-1">
          <Label htmlFor="filament-search">Product name</Label>
          <Input
            id="filament-search"
            placeholder="e.g. PLA Basic"
            value={input}
            maxLength={120}
            onChange={(event) => setInput(event.target.value)}
          />
        </div>
        <Button size="small" variant="secondary" type="submit">Search</Button>
        {(input || search) && (
          <Button size="small" variant="transparent" type="button" onClick={() => { setInput(""); setSearch(""); setPage(0); }}>Clear search</Button>
        )}
      </form>

      {(categories.isPending || (categories.data?.length && products.isPending)) ? (
        <Text role="status" size="small" className="text-ui-fg-subtle">Loading filaments…</Text>
      ) : categories.isError || products.isError ? (
        <div className="flex flex-wrap items-center gap-2">
          <Text role="alert" size="small">Couldn’t load the filament catalogue. Existing selections are not changed.</Text>
          <Button size="small" variant="secondary" type="button" onClick={() => void (categories.isError ? categories.refetch() : products.refetch())}>Retry</Button>
        </div>
      ) : categories.data?.length === 0 ? (
        <Text size="small" className="text-ui-fg-subtle">No active public Filament category found. You can still remove saved selections.</Text>
      ) : count === 0 ? (
        <Text size="small" className="text-ui-fg-subtle">No filament products matched this search.</Text>
      ) : (
        <>
          <ul className="divide-y divide-ui-border-base rounded-lg border border-ui-border-base px-3">
            {products.data?.products.map((product) => (
              <li key={product.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <Text size="small" className="min-w-0 break-words">{product.title}</Text>
                {product.discountable === true ? (
                  <Button
                    type="button"
                    size="small"
                    variant="secondary"
                    aria-label={`Choose variants for ${product.title}`}
                    aria-pressed={selectedProduct?.id === product.id}
                    disabled={disabled}
                    onClick={() => onChoose({ id: product.id, title: product.title, eligibleFromSearch: true })}
                  >
                    Choose variants
                  </Button>
                ) : (
                  <Text size="small" className="text-ui-fg-subtle">Discounts disabled</Text>
                )}
              </li>
            ))}
          </ul>
          {count > searchPageSize && (
            <nav aria-label="Product pages" className="flex flex-wrap gap-2">
              <Button type="button" size="small" variant="secondary" disabled={page === 0 || products.isFetching} onClick={() => setPage(page - 1)}>Previous products</Button>
              <Button type="button" size="small" variant="secondary" disabled={(page + 1) * searchPageSize >= count || products.isFetching} onClick={() => setPage(page + 1)}>Next products</Button>
            </nav>
          )}
        </>
      )}
    </section>
  );
}
