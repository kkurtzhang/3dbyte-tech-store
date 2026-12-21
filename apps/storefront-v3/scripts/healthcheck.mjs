// Standalone Docker health probe. Compose supplies its own probe during migration.
const port = process.env.PORT || "3000"
const expected = process.env.STOREFRONT_RELEASE_SHA

try {
  const response = await fetch(`http://127.0.0.1:${port}/api/health`, {
    redirect: "error",
    signal: AbortSignal.timeout(4000),
  })
  const health = await response.json()
  if (
    response.status !== 200 ||
    health.service !== "storefront" ||
    health.status !== "ok" ||
    (expected && health.releaseSha !== expected)
  ) {
    process.exitCode = 1
  }
} catch {
  process.exitCode = 1
}
