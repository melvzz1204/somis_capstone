import { useCallback, useEffect, useState } from "react";
import API from "../api/axios";
import { useRealtimeRefresh } from "./useRealtimeRefresh";

// Catalog of academic periods that already hold organization data. The active
// period is always present; older periods are shown as archived (read-only).
export function useAcademicPeriods() {
  const [active, setActive] = useState(null);
  const [periods, setPeriods] = useState([]);
  const [isLoading, setIsLoading] = useState(true);

  const loadPeriods = useCallback(async () => {
    try {
      const response = await API.get("/organizations/academic-periods");
      const data = response?.data || response;
      if (data?.active) setActive(data.active);
      if (Array.isArray(data?.periods)) {
        // Baseline starts at AY 2026-2027; never show earlier periods.
        setPeriods(
          data.periods.filter(
            (period) => Number(String(period.academicYear).slice(0, 4)) >= 2026,
          ),
        );
      }
    } catch {
      // Keep the last known catalog when the request fails.
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      loadPeriods();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadPeriods]);

  useRealtimeRefresh(
    ["organizations", "fees", "transactions", "organization-documents"],
    loadPeriods,
  );

  return { periods, active, isLoading };
}

export default useAcademicPeriods;
