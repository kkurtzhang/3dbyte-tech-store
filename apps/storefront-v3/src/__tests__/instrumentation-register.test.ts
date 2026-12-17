const loadNodeTracingMock = jest.fn()
const registerNodeTracingMock = jest.fn()

jest.mock("../../instrumentation.node", () => {
  loadNodeTracingMock()
  return { registerNodeTracing: registerNodeTracingMock }
})

describe("storefront instrumentation entrypoint", () => {
  const originalEnv = process.env

  beforeEach(() => {
    jest.resetModules()
    jest.clearAllMocks()
    process.env = { ...originalEnv, NEXT_RUNTIME: "nodejs" }
  })

  afterEach(() => {
    process.env = originalEnv
  })

  it("never loads Node tracing dependencies for explicit provider-off preview", async () => {
    process.env.APP_ENV = "commerce-preview"
    process.env.OTEL_SDK_DISABLED = "true"
    const { register } = await import("../../instrumentation")

    await register()

    expect(loadNodeTracingMock).not.toHaveBeenCalled()
    expect(registerNodeTracingMock).not.toHaveBeenCalled()
  })

  it.each([
    ["staging", "true"],
    ["production", "true"],
    ["commerce-preview", "false"],
    ["commerce-preview", undefined],
  ])("preserves normal Node registration for %s (disabled=%s)", async (appEnv, disabled) => {
    process.env.APP_ENV = appEnv
    if (disabled === undefined) delete process.env.OTEL_SDK_DISABLED
    else process.env.OTEL_SDK_DISABLED = disabled
    const { register } = await import("../../instrumentation")

    await register()

    expect(loadNodeTracingMock).toHaveBeenCalledTimes(1)
    expect(registerNodeTracingMock).toHaveBeenCalledTimes(1)
  })

  it("still does not load Node tracing at the edge", async () => {
    process.env.NEXT_RUNTIME = "edge"
    const { register } = await import("../../instrumentation")

    await register()

    expect(loadNodeTracingMock).not.toHaveBeenCalled()
  })
})
