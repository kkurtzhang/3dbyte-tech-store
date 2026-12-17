type ActionMap = ReadonlyMap<string, string>
export function compileActions(manifest: unknown): ActionMap
export function allowsCommerceRequest(request: Readonly<{
  path: string
  method: string
  action?: string | null
  origin?: string | null
  fetchSite?: string | null
  image?: string | null
  sandboxReady?: boolean
  actionMap: ActionMap
}>): boolean
