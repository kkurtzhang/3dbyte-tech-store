export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    // The provider-off preview must not load the Node tracing dependency graph
    // at all: standalone output need not ship the unused SDK externals.
    if (
      process.env.APP_ENV === "commerce-preview" &&
      process.env.OTEL_SDK_DISABLED === "true"
    ) return;

    const { registerNodeTracing } = await import("./instrumentation.node");

    await registerNodeTracing();
  }
}
