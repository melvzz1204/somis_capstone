import { useEffect, useRef } from "react";
import { realtimeSocket } from "../api/socket";

const normalize = (value) => String(value || "").trim();

// Subscribes a component to the shared `data-updated` broadcast and refreshes
// only when the changed resource is relevant. Refreshes are debounced so a
// burst of writes (for example a fee save followed by its approval) results in
// one refetch instead of many.
export function useRealtimeRefresh(
  resources,
  onRefresh,
  { organizationId = "", debounceMs = 400, fallbackMs = 0 } = {},
) {
  const refreshRef = useRef(onRefresh);
  const resourceKey = Array.isArray(resources)
    ? resources.join("|")
    : String(resources || "");

  useEffect(() => {
    refreshRef.current = onRefresh;
  }, [onRefresh]);

  useEffect(() => {
    if (!resourceKey) return undefined;

    const wanted = new Set(resourceKey.split("|").filter(Boolean));
    let timer = null;

    const scheduleRefresh = () => {
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        timer = null;
        refreshRef.current?.();
      }, debounceMs);
    };

    const handleDataUpdated = (payload) => {
      if (!payload) return;
      const resource = normalize(payload.resource);
      if (wanted.size > 0 && !wanted.has(resource)) return;

      const ownOrg = normalize(organizationId);
      const eventOrg = normalize(payload.organization);
      if (ownOrg && eventOrg && eventOrg !== ownOrg) return;

      scheduleRefresh();
    };

    const handleVisibility = () => {
      if (document.visibilityState === "visible" && !realtimeSocket.connected) {
        scheduleRefresh();
      }
    };

    const handleConnect = () => scheduleRefresh();

    realtimeSocket.on("data-updated", handleDataUpdated);
    realtimeSocket.on("connect", handleConnect);
    document.addEventListener("visibilitychange", handleVisibility);
    const fallbackTimer =
      fallbackMs > 0
        ? window.setInterval(() => {
            if (!realtimeSocket.connected) scheduleRefresh();
          }, fallbackMs)
        : null;

    return () => {
      if (timer) window.clearTimeout(timer);
      if (fallbackTimer) window.clearInterval(fallbackTimer);
      realtimeSocket.off("data-updated", handleDataUpdated);
      realtimeSocket.off("connect", handleConnect);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [resourceKey, organizationId, debounceMs, fallbackMs]);
}

export default useRealtimeRefresh;
