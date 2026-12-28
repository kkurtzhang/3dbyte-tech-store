import { Button } from "@/components/ui/button"

export function CartUnavailable({
  loading,
  retry,
}: {
  loading: boolean
  retry: () => Promise<void>
}) {
  return (
    <div className="mx-auto max-w-md space-y-4 px-4 py-12 text-center">
      <div role="status" className="space-y-2">
        <h2 className="text-xl font-semibold">We couldn’t load your cart</h2>
        <p className="text-sm text-muted-foreground">
          Please try again in a moment. You don’t need to add your items again.
        </p>
      </div>
      <Button type="button" disabled={loading} onClick={() => void retry()}>
        {loading ? "Checking cart…" : "Try again"}
      </Button>
    </div>
  )
}
