export function latest(write: () => Promise<unknown>): () => Promise<void> {
  let writing: Promise<void> | undefined
  let isStale = false

  const run = async () => {
    while (isStale) {
      isStale = false
      await write()
    }

    writing = undefined
  }

  return () => {
    isStale = true

    return (writing ??= run())
  }
}
