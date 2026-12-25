import { useEffect, useState } from "react";
import { Refused } from "../api";

/** Counts down the seconds that a refusal says to wait. */
export function useWait() {
  const [until, setUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const left = Math.max(0, Math.ceil((until - now) / 1000));
  useEffect(() => {
    if (left === 0) return;
    const timer = setTimeout(() => setNow(Date.now()), 250);
    return () => clearTimeout(timer);
  });
  return {
    left,
    /** Starts to count when `error` says to wait. */
    note(error: unknown) {
      if (!(error instanceof Refused) || error.status !== 429 || !error.retryAfter) return false;
      const from = Date.now();
      setNow(from);
      setUntil(from + error.retryAfter * 1000);
      return true;
    },
  };
}
