"use client";

import { useMemo } from "react";
import { useRouter } from "next/navigation";
import { CalendarCheck2, CheckCircle2, ChevronRight, ShieldCheck } from "lucide-react";
import { useStore } from "@/lib/data/store";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

export function getTodayIstIso(): string {
  try {
    return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export function isLastDayOfMonthIso(isoDate: string): boolean {
  const [y, m, d] = isoDate.split("-").map(Number);
  if (!y || !m || !d) return false;
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return d === lastDay;
}

export function MonthlyConfirmBanner({
  todayIso,
  scopedEmployeeIds,
  targetEmployeeId,
}: {
  todayIso?: string;
  scopedEmployeeIds?: Set<string>;
  targetEmployeeId?: string;
}) {
  const { data, session } = useStore();
  const router = useRouter();

  const resolvedToday = todayIso || getTodayIstIso();
  const isLastDay = useMemo(() => isLastDayOfMonthIso(resolvedToday), [resolvedToday]);
  const period = resolvedToday.slice(0, 7);

  const monthLabel = useMemo(() => {
    try {
      return new Date(period + "-01T00:00:00Z").toLocaleDateString("en-IN", {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      });
    } catch {
      return period;
    }
  }, [period]);

  const role = session?.role;
  const selfId = targetEmployeeId || session?.employeeId || session?.userId || "";
  const isEmployee = role === "employee";

  const stats = useMemo(() => {
    const confirmations = (data.monthlyConfirmations || []).filter(
      (c) => c.period === period && c.status === "Confirmed"
    );
    const confirmedSet = new Set(confirmations.map((c) => c.employeeId));
    const selfConfirmed = confirmedSet.has(selfId);

    const eligible = data.employees.filter((e) => {
      if (e.status === "Inactive" || e.status === "Resigned") return false;
      if (scopedEmployeeIds) return scopedEmployeeIds.has(e.id);
      return true;
    });
    const teamConfirmedCount = eligible.filter((e) => confirmedSet.has(e.id)).length;
    return {
      selfConfirmed,
      teamTotal: eligible.length,
      teamConfirmedCount,
      pendingCount: Math.max(0, eligible.length - teamConfirmedCount),
    };
  }, [data.monthlyConfirmations, data.employees, period, selfId, scopedEmployeeIds]);

  // Only highlight on the dashboard top on the last day of every month
  if (!isLastDay) return null;

  const isAllClear = isEmployee ? stats.selfConfirmed : stats.teamTotal > 0 && stats.pendingCount === 0;

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => router.push("/attendance/confirm")}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          router.push("/attendance/confirm");
        }
      }}
      className={
        isAllClear
          ? "group flex cursor-pointer flex-col gap-3 rounded-2xl border-2 border-emerald-500/40 bg-gradient-to-r from-emerald-500/12 via-card to-teal-500/10 p-4 shadow-sm transition-all hover:border-emerald-500/70 hover:shadow-md sm:flex-row sm:items-center sm:justify-between"
          : "group flex cursor-pointer flex-col gap-3 rounded-2xl border-2 border-amber-500/60 bg-gradient-to-r from-amber-500/15 via-primary/10 to-rose-500/10 p-4 shadow-md ring-2 ring-amber-500/20 transition-all hover:border-amber-500 hover:shadow-lg sm:flex-row sm:items-center sm:justify-between"
      }
    >
      <div className="flex items-start gap-3 sm:items-center">
        <div
          className={
            isAllClear
              ? "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-700 dark:text-emerald-300"
              : "relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-500/20 text-amber-700 dark:text-amber-300"
          }
        >
          {isAllClear ? <CheckCircle2 className="h-5 w-5" /> : <CalendarCheck2 className="h-5 w-5" />}
          {!isAllClear && (
            <span className="absolute -right-1 -top-1 flex h-3 w-3">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-500 opacity-75" />
              <span className="relative inline-flex h-3 w-3 rounded-full bg-amber-500" />
            </span>
          )}
        </div>
        <div className="min-w-0 space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-bold text-foreground">
              {isEmployee
                ? isAllClear
                  ? `${monthLabel} Attendance Confirmed for Payroll`
                  : `Action Required: Confirm Attendance for ${monthLabel} Payroll`
                : `Month-End Payroll Confirmation (${stats.teamConfirmedCount}/${stats.teamTotal} Confirmed)`}
            </span>
            <Badge
              variant="outline"
              className={
                isAllClear
                  ? "border-emerald-500/40 bg-emerald-500/15 text-[10px] font-bold text-emerald-700 dark:text-emerald-300"
                  : "border-amber-500/50 bg-amber-500/20 text-[10px] font-bold text-amber-800 dark:text-amber-200"
              }
            >
              {isAllClear ? "Payroll Ready" : "Last Day of Month"}
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            {isEmployee
              ? isAllClear
                ? "Your full monthly attendance calendar is confirmed for payroll processing. Click to review."
                : `Today is the last day of ${monthLabel}. Review your full-month attendance calendar and confirm for payroll data.`
              : `Last day of ${monthLabel}: employees must confirm monthly attendance for payroll (${stats.pendingCount} pending). Managers, HR & Super Admin can also confirm team records.`}
          </p>
        </div>
      </div>

      <Button
        type="button"
        size="sm"
        onClick={(e) => {
          e.stopPropagation();
          router.push("/attendance/confirm");
        }}
        className={
          isAllClear
            ? "shrink-0 gap-1.5 rounded-xl bg-emerald-600 text-xs font-semibold text-white hover:bg-emerald-700"
            : "shrink-0 gap-1.5 rounded-xl bg-amber-600 text-xs font-semibold text-white shadow-sm hover:bg-amber-700"
        }
      >
        <ShieldCheck className="h-4 w-4" />
        {isAllClear ? "View Confirmation Calendar" : "Confirm Attendance"}
        <ChevronRight className="h-3.5 w-3.5" />
      </Button>
    </div>
  );
}
