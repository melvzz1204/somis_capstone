import { useCallback, useEffect, useState } from "react";
import API from "../api/axios";
import { getEffectiveAcademicPeriod } from "./academicPeriod";
import { useRealtimeRefresh } from "./useRealtimeRefresh";

// Returns the OVPSAS-controlled academic period and refreshes it whenever an
// administrator saves a new one. Every dashboard that depends on the active
// period should use this hook so the year updates live without a reload.
export function useActiveAcademicPeriod(organization) {
  const [period, setPeriod] = useState(() =>
    getEffectiveAcademicPeriod(organization),
  );

  const loadPeriod = useCallback(async () => {
    try {
      const response = await API.get("/organizations/academic-period");
      if (response?.academicYear && response?.semester) {
        setPeriod(response);
      }
    } catch {
      // Keep the last known period when the request fails.
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      loadPeriod();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadPeriod, organization?._id]);

  // A websocket event can be missed when a tab sleeps or reconnects. Refetch
  // when the window regains focus and while the tab stays visible so the
  // active period eventually catches up even without a reload.
  useEffect(() => {
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") loadPeriod();
    };
    const refreshOnFocus = () => loadPeriod();
    const interval = window.setInterval(refreshWhenVisible, 30000);

    window.addEventListener("focus", refreshOnFocus);
    window.addEventListener("online", refreshOnFocus);
    document.addEventListener("visibilitychange", refreshWhenVisible);

    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", refreshOnFocus);
      window.removeEventListener("online", refreshOnFocus);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [loadPeriod]);

  useRealtimeRefresh(["organizations"], loadPeriod);

  return period;
}

export default useActiveAcademicPeriod;
