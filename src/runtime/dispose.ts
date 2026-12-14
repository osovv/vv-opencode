export async function disposeAll(cleanups: Array<() => void | Promise<void>>): Promise<void> {
  const failures: unknown[] = [];
  for (const cleanup of cleanups.splice(0).reverse()) {
    try {
      await cleanup();
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length === 1) throw failures[0];
  if (failures.length) throw new AggregateError(failures, "Multiple cleanups failed");
}

export async function withRegistrations(
  runtime: { release(): Promise<void> },
  register: (own: (registration: { dispose(): void | Promise<void> }) => void) => Promise<void>,
): Promise<() => Promise<void>> {
  const cleanups: Array<() => void | Promise<void>> = [() => runtime.release()];
  try {
    await register((registration) => cleanups.push(() => registration.dispose()));
  } catch (error) {
    await disposeAll(cleanups).catch(() => {}); // Preserve the setup failure.
    throw error;
  }
  return () => disposeAll(cleanups);
}
