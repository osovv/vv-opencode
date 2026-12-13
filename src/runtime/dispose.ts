// FILE: src/runtime/dispose.ts
// VERSION: 1.1.0
// START_MODULE_CONTRACT
//   PURPOSE: Drain an owned cleanup stack in reverse acquisition order.
//   SCOPE: Claim all callbacks before awaiting any releases. Attempt each once before surfacing failures. Roll back partial setup without masking its error.
//   DEPENDS: []
//   LINKS: [M-NATIVE-RUNTIME]
// END_MODULE_CONTRACT
//
// START_MODULE_MAP
//   disposeAll - Consume the caller's stack even when callbacks fail.
//   withRegistrations - Own each successful registration and release the runtime last.
// END_MODULE_MAP
//
// START_CHANGE_SUMMARY
//   LAST_CHANGE: [C-RUNTIME-OWNERSHIP T-001 - Share teardown and plugin rollback across native owners.]
// END_CHANGE_SUMMARY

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
