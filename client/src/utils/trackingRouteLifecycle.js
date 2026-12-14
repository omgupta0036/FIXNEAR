// React StrictMode replays effect cleanup/setup in development. Defer request
// cancellation by one task so a replay can reclaim the active request, while a
// real unmount still aborts it promptly.
export const createDeferredRouteAbort = (abort, { schedule = globalThis.setTimeout, cancel = globalThis.clearTimeout } = {}) => {
  let pendingTimer = null;
  return {
    mount() {
      if (pendingTimer !== null) {
        cancel(pendingTimer);
        pendingTimer = null;
      }
    },
    unmount() {
      if (pendingTimer !== null) cancel(pendingTimer);
      pendingTimer = schedule(() => {
        pendingTimer = null;
        abort();
      }, 0);
    }
  };
};
