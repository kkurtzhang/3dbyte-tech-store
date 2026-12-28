// Limit how long a view waits for a read. The SDK may still finish later.
// Never use this for writes, where a timeout would leave the outcome unknown.
export class ReadTimeout extends Error {}

export async function withinReadDeadline<T>(read: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      read,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new ReadTimeout("Store read timed out")), ms)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

export async function readOptionalOffer<T>(read: Promise<T>) {
  try {
    return await withinReadDeadline(read, 3000)
  } catch (error) {
    if (!(error instanceof ReadTimeout)) throw error
    return null
  }
}
