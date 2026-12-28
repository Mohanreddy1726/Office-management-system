"use client";

import { useEffect, useState } from "react";
import { Clock } from "lucide-react";
import { useStore } from "@/lib/data/store";
import { getNextAdmsFetchInfo } from "@/lib/adms-schedule";
import { cn } from "@/lib/utils";

/**
 * Displays the next scheduled ADMS attendance fetch time & live countdown
 * strictly for Super Admin and HR Admin. Pure browser calculation (0 Vercel CPU).
 */
export function AdmsNextFetchTimer({ className }: { className?: string }) {
  const { session } = useStore();
  const isAuthorized = session?.role === "super_admin" || session?.role === "hr_admin";
  const [nowMs, setNowMs] = useState<number | null>(null);

  useEffect(() => {
    if (!isAuthorized) return;
    setNowMs(Date.now());
    const timer = setInterval(() => {
      if (typeof document === "undefined" || document.visibilityState === "visible") {
        setNowMs(Date.now());
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [isAuthorized]);

  if (!isAuthorized || nowMs === null) return null;

  const info = getNextAdmsFetchInfo(new Date(nowMs));

  return (
    <div
      className={cn(
        "inline-flex items-center gap-2 rounded-lg border border-sky-500/25 bg-sky-500/5 px-2.5 py-1 text-[11px] text-sky-800 dark:text-sky-300 shadow-xs",
        className
      )}
      title={`ADMS Schedule (${info.windowLabel}) · Next automatic attendance fetch at ${info.nextFetchTimeLabel}`}
    >
      <Clock className="h-3.5 w-3.5 shrink-0 text-sky-600 dark:text-sky-400" />
      <span className="font-medium text-muted-foreground">Next Fetch:</span>
      <span className="font-semibold text-foreground">{info.nextFetchTimeLabel}</span>
      <span className="rounded bg-sky-500/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-sky-700 dark:text-sky-300 tabular-nums">
        {info.countdownText}
      </span>
    </div>
  );
}
