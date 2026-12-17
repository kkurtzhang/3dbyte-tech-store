import Link from "next/link"

interface PreviewSearchFiltersProps {
  query: string
  inStockOnly: boolean
  hasKnownAvailability: boolean
  unavailable?: boolean
}

export function previewAvailabilityUrl(query: string, inStockOnly: boolean) {
  const params = new URLSearchParams()
  if (query) params.set("q", query)
  if (inStockOnly) params.set("inStock", "true")

  return params.size ? `/search?${params}` : "/search"
}

/** The demo index does not promise brand, category, price or option facets. */
export function PreviewSearchFilters({
  query,
  inStockOnly,
  hasKnownAvailability,
  unavailable,
}: PreviewSearchFiltersProps) {
  return (
    <section aria-label="Preview catalogue filters" className="space-y-3">
      <h3 className="font-semibold">Filters</h3>
      {hasKnownAvailability ? (
        <nav aria-label="Preview availability" className="flex flex-col items-start gap-2 text-sm">
          <Link
            href={previewAvailabilityUrl(query, true)}
            prefetch={false}
            aria-current={inStockOnly ? "true" : undefined}
            className="underline aria-[current=true]:font-semibold"
          >
            In stock only
          </Link>
          <Link
            href={previewAvailabilityUrl(query, false)}
            prefetch={false}
            aria-current={!inStockOnly ? "true" : undefined}
            className="underline aria-[current=true]:font-semibold"
          >
            All preview products
          </Link>
        </nav>
      ) : (
        <>
          <p role="status" className="text-sm text-muted-foreground">
            {unavailable ? "Filters are temporarily unavailable." : "No filters available for these preview results."}
          </p>
          {inStockOnly && (
            <Link href={previewAvailabilityUrl(query, false)} prefetch={false} className="text-sm underline">
              All preview products
            </Link>
          )}
        </>
      )}
    </section>
  )
}
