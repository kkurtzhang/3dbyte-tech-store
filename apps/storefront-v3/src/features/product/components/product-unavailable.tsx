"use client"

import { Button } from "@/components/ui/button"

export function ProductUnavailable({ title }: { title?: string }) {
  return (
    <section className="container mx-auto space-y-4 py-20 text-center">
      <h1 className="text-2xl font-semibold">{title || "Product details"}</h1>
      <p className="mx-auto max-w-md text-muted-foreground" role="status">
        Live prices and stock are temporarily unavailable. Please try again in a moment.
      </p>
      <Button type="button" onClick={() => window.location.reload()}>Try again</Button>
    </section>
  )
}
