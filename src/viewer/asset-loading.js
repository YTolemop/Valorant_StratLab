/** Load a bounded texture queue; never retain a partially loaded failed batch. */
export async function loadTextureBatch(
  names,
  load,
  { signal, onProgress = () => {}, concurrency = 16 } = {},
) {
  if (!Number.isInteger(concurrency) || concurrency < 1)
    throw new RangeError('Texture concurrency must be a positive integer.');
  const entries = [...new Set(names)],
    textures = new Map();
  let next = 0,
    failure;
  const cancelled = () => signal?.aborted;
  const abortError = () =>
    signal?.reason ?? new DOMException('Loading cancelled', 'AbortError');
  if (cancelled()) throw abortError();
  let rejectFailure;
  const failed = new Promise((_, reject) => {
    rejectFailure = reject;
  });
  const fail = (cause) => {
    if (failure) return;
    failure = cause;
    for (const texture of textures.values()) texture.dispose();
    textures.clear();
    rejectFailure(cause);
  };
  const abort = () => fail(abortError());
  signal?.addEventListener('abort', abort, { once: true });
  const workers = Promise.all(
    Array.from({ length: Math.min(concurrency, entries.length) }, async () => {
      while (next < entries.length && !failure && !cancelled()) {
        const name = entries[next++];
        let texture;
        try {
          // Retry a transient request once, while keeping the same concurrency cap.
          try {
            texture = await load(name);
          } catch (cause) {
            if (cancelled() || failure) throw cause;
            texture = await load(name);
          }
          if (failure || cancelled()) {
            texture.dispose();
            return;
          }
          textures.set(name, texture);
          onProgress(textures.size, entries.length);
        } catch (cause) {
          fail(
            cancelled()
              ? abortError()
              : new Error(`Texture "${name}" failed to load.`, { cause }),
          );
        }
      }
    }),
  );
  try {
    // Image loading may stall independently of another failed request. Surface
    // failure/cancellation now; workers still own and dispose any late images.
    await Promise.race([workers, failed]);
    if (failure || cancelled()) throw failure ?? abortError();
    return textures;
  } finally {
    signal?.removeEventListener('abort', abort);
  }
}
