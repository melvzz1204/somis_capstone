import { useEffect, useRef } from "react";

// Keep a local period selection in sync when OVPSAS changes the global
// academic period. The callback runs after the effect so React does not warn
// about synchronous state updates inside an effect.
export function useActivePeriodSync(activePeriod, onSync) {
  const onSyncRef = useRef(onSync);
  const lastKeyRef = useRef("");
  const academicYear = activePeriod?.academicYear || "";
  const semester = activePeriod?.semester || "";

  useEffect(() => {
    onSyncRef.current = onSync;
  }, [onSync]);

  useEffect(() => {
    if (!academicYear) return undefined;
    const key = `${academicYear}|${semester}`;
    if (lastKeyRef.current === key) return undefined;
    lastKeyRef.current = key;

    const timer = window.setTimeout(() => {
      onSyncRef.current?.({ academicYear, semester });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [academicYear, semester]);
}

export default useActivePeriodSync;
