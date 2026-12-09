import { useCallback, useEffect, useState } from "react";
import API from "../api/axios";
import { realtimeSocket } from "../api/socket";

const EMPTY_COUNTS = {
  resolutions: 0,
  dues: 0,
  annualReport: 0,
  activityPlan: 0,
};

// New-entry badges for the resolution, dues, accomplishment report, and
// organization plan tabs. Counts clear when the user opens the tab or performs
// an action; the backend stores the per-user last-seen timestamp.
export function useNotificationBadges() {
  const [counts, setCounts] = useState(EMPTY_COUNTS);

  const refresh = useCallback(async () => {
    try {
      const response = await API.get("/notifications/counts");
      const data = response?.data || {};
      setCounts({
        resolutions: Number(data.resolutions || 0),
        dues: Number(data.dues || 0),
        annualReport: Number(data.annualReport || 0),
        activityPlan: Number(data.activityPlan || 0),
      });
    } catch {
      // A badge must never break the dashboard; keep the last known counts.
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => refresh(), 0);
    const handleDataUpdated = (payload) => {
      if (!payload) return;
      if (
        !["resolutions", "fees", "organization-documents"].includes(
          payload.resource,
        )
      ) {
        return;
      }
      refresh();
    };
    realtimeSocket.on("data-updated", handleDataUpdated);
    const fallbackTimer = window.setInterval(() => {
      if (!realtimeSocket.connected) refresh();
    }, 60000);
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(fallbackTimer);
      realtimeSocket.off("data-updated", handleDataUpdated);
    };
  }, [refresh]);

  const markSeen = useCallback(
    async (keys) => {
      const list = (Array.isArray(keys) ? keys : [keys]).filter(Boolean);
      if (list.length === 0) return;
      try {
        await API.patch("/notifications/seen", { keys: list });
      } catch {
        // The next refresh keeps the badge accurate.
      } finally {
        refresh();
      }
    },
    [refresh],
  );

  return { counts, refresh, markSeen };
}

export default useNotificationBadges;
