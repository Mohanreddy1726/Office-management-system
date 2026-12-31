"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CalendarCheck2,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Fingerprint,
  HelpCircle,
  RefreshCw,
  Search,
  ShieldCheck,
  Users,
} from "lucide-react";
import { AppShell } from "@/components/shell";
import { useStore } from "@/lib/data/store";
import { useScope } from "@/components/form-bits";
import { PageHeader, KpiCard, StatusBadge, EmployeeAvatar } from "@/components/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { fmtDate } from "@/lib/format";
import {
  evaluateMonthlyAttendancePolicy,
  getEmployeeWeekOffPolicy,
} from "@/lib/policies";
import { getTodayIstIso, isLastDayOfMonthIso } from "@/components/attendance/MonthlyConfirmBanner";
import type { AttendanceRecord } from "@/lib/data/types";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

function shiftYearMonth(ym: string, delta: number): string {
  const [yStr, mStr] = ym.split("-");
  const d = new Date(Date.UTC(Number(yStr) || 2026, (Number(mStr) || 1) - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

interface DayCalendarCell {
  dateStr: string;
  dayNum: number;
  weekday: number;
  status: string;
  subLabel?: string;
  record?: AttendanceRecord;
  holidayName?: string;
  leaveType?: string;
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DAY_FULL = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export default function ConfirmAttendancePage() {
  const {
    data,
    session,
    refreshAttendance,
    refreshMonthlyConfirmations,
    confirmMonthlyAttendance,
  } = useStore();
  const { isEmployee, isManager, isAdmin, uid, inScope } = useScope();

  const todayIso = useMemo(() => getTodayIstIso(), []);
  const currentPeriod = todayIso.slice(0, 7);
  const [activeMonth, setActiveMonth] = useState<string>(currentPeriod);
  const [selectedEmpId, setSelectedEmpId] = useState<string>(uid);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [empSearch, setEmpSearch] = useState<string>("");
  const [confFilter, setConfFilter] = useState<"all" | "pending" | "confirmed">("all");
  const [verifiedChecked, setVerifiedChecked] = useState<boolean>(true);
  const [remarks, setRemarks] = useState<string>("");
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState<boolean>(false);

  const scopedEmployees = useMemo(
    () =>
      data.employees
        .filter((e) => e.status !== "Inactive" && e.status !== "Resigned" && inScope(e.id))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [data.employees, inScope]
  );

  useEffect(() => {
    if (isEmployee) {
      setSelectedEmpId(uid);
      return;
    }
    if (
      scopedEmployees.length > 0 &&
      !scopedEmployees.some((e) => e.id === selectedEmpId)
    ) {
      const self = scopedEmployees.find((e) => e.id === uid);
      setSelectedEmpId(self?.id || scopedEmployees[0].id);
    }
  }, [isEmployee, uid, scopedEmployees, selectedEmpId]);

  useEffect(() => {
    refreshMonthlyConfirmations(activeMonth);
  }, [activeMonth, refreshMonthlyConfirmations]);

  const confirmationByEmp = useMemo(() => {
    const map = new Map<string, (typeof data.monthlyConfirmations)[number]>();
    for (const c of data.monthlyConfirmations || []) {
      if (c.period === activeMonth && c.status === "Confirmed") {
        map.set(c.employeeId, c);
      }
    }
    return map;
  }, [data.monthlyConfirmations, activeMonth]);

  const activeEmp = useMemo(
    () =>
      data.employees.find((e) => e.id === selectedEmpId) ||
      scopedEmployees[0] ||
      data.employees.find((e) => e.id === uid),
    [data.employees, scopedEmployees, selectedEmpId, uid]
  );

  const effectiveEmpId = activeEmp?.id || selectedEmpId || uid;
  const activeWeekOffPolicy = useMemo(() => getEmployeeWeekOffPolicy(activeEmp), [activeEmp]);
  const currentConfirmation = confirmationByEmp.get(effectiveEmpId);

  const monthLabel = useMemo(() => {
    try {
      return new Date(activeMonth + "-01T00:00:00Z").toLocaleDateString("en-IN", {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      });
    } catch {
      return activeMonth;
    }
  }, [activeMonth]);

  const isLastDayNow = activeMonth === currentPeriod && isLastDayOfMonthIso(todayIso);

  // Build calendar cells for selected employee & month
  const calendarData = useMemo(() => {
    const [yStr, mStr] = activeMonth.split("-");
    const year = Number(yStr) || 2026;
    const monthNum = Number(mStr) || 1;
    const daysInMonth = new Date(Date.UTC(year, monthNum, 0)).getUTCDate() || 30;
    const offset = new Date(Date.UTC(year, monthNum - 1, 1)).getUTCDay();

    const attByDate = new Map<string, AttendanceRecord>();
    for (const rec of data.attendance) {
      if (rec.employeeId === effectiveEmpId && rec.date?.startsWith(activeMonth)) {
        attByDate.set(rec.date, rec);
      }
    }

    const approvedLeaves = data.leaves.filter(
      (l) => l.employeeId === effectiveEmpId && l.status === "Approved"
    );
    const leaveDateMap = new Map<string, string>();
    for (const lv of approvedLeaves) {
      const start = new Date(lv.startDate + "T00:00:00Z");
      const end = new Date((lv.endDate || lv.startDate) + "T00:00:00Z");
      for (let i = 0; i < 31 && !isNaN(start.getTime()) && !isNaN(end.getTime()) && start <= end; i++) {
        const dStr = start.toISOString().slice(0, 10);
        if (dStr.startsWith(activeMonth)) {
          leaveDateMap.set(dStr, lv.type);
        }
        start.setUTCDate(start.getUTCDate() + 1);
      }
    }

    const empBranch = (activeEmp?.branch || "").toLowerCase();
    const holidayByDate = new Map<string, string>();
    for (const h of data.holidays) {
      if (!h.date?.startsWith(activeMonth)) continue;
      const applies =
        h.branches === "All" ||
        !Array.isArray(h.branches) ||
        h.branches.length === 0 ||
        h.branches.some((b) => String(b).toLowerCase() === empBranch || String(b).toLowerCase() === "all");
      if (applies) {
        holidayByDate.set(h.date, h.name);
      }
    }

    const cells: DayCalendarCell[] = [];
    for (let day = 1; day <= daysInMonth; day++) {
      const dateStr = `${activeMonth}-${String(day).padStart(2, "0")}`;
      const weekday = new Date(dateStr + "T00:00:00Z").getUTCDay();
      const rec = attByDate.get(dateStr);
      const hol = holidayByDate.get(dateStr);
      const lvType = leaveDateMap.get(dateStr);
      const isDefaultOff =
        activeWeekOffPolicy.mode === "fixed" &&
        DAY_FULL[weekday] === (activeWeekOffPolicy.defaultDay || "Sunday");

      let status = "Upcoming";
      let subLabel: string | undefined;

      if (rec) {
        status = rec.status;
        if (rec.exception) subLabel = rec.exception;
      } else if (hol) {
        status = "Holiday";
        subLabel = hol;
      } else if (lvType === "Week Off") {
        status = "Week Off";
        subLabel = "Chosen Week Off";
      } else if (lvType) {
        status = "Leave";
        subLabel = lvType;
      } else if (isDefaultOff) {
        status = "Week Off";
        subLabel = "Paid Week Off";
      } else if (dateStr <= todayIso) {
        status = "No Log";
      }

      cells.push({
        dateStr,
        dayNum: day,
        weekday,
        status,
        subLabel,
        record: rec,
        holidayName: hol,
        leaveType: lvType,
      });
    }

    const policyEval = evaluateMonthlyAttendancePolicy(
      effectiveEmpId,
      activeMonth,
      data.attendance,
      data.leaves,
      activeEmp,
      data.holidays
    );

    const counts = {
      present: cells.filter((c) => c.status === "Present").length,
      late: cells.filter((c) => c.status === "Late").length,
      halfDay: cells.filter((c) => c.status === "Half Day").length,
      leave: cells.filter((c) => c.status === "Leave").length,
      weekOff: cells.filter((c) => c.status === "Week Off").length,
      holiday: cells.filter((c) => c.status === "Holiday").length,
      absent: cells.filter((c) => c.status === "Absent").length,
      lopDays: policyEval.cappedLopDays,
    };

    return { offset, daysInMonth, cells, counts, policyEval };
  }, [activeMonth, data.attendance, data.leaves, data.holidays, effectiveEmpId, activeEmp, activeWeekOffPolicy, todayIso]);

  const activeDayCell = useMemo(
    () =>
      calendarData.cells.find((c) => c.dateStr === selectedDay) ||
      calendarData.cells.find((c) => c.dateStr === todayIso) ||
      calendarData.cells[0],
    [calendarData.cells, selectedDay, todayIso]
  );

  const filteredTeamRoster = useMemo(() => {
    return scopedEmployees.filter((e) => {
      const isConf = confirmationByEmp.has(e.id);
      if (confFilter === "confirmed" && !isConf) return false;
      if (confFilter === "pending" && isConf) return false;
      if (empSearch.trim()) {
        const q = empSearch.toLowerCase();
        return (
          e.name.toLowerCase().includes(q) ||
          e.id.toLowerCase().includes(q) ||
          (e.department || "").toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [scopedEmployees, confirmationByEmp, confFilter, empSearch]);

  const teamConfirmedCount = scopedEmployees.filter((e) => confirmationByEmp.has(e.id)).length;
  const teamPendingCount = Math.max(0, scopedEmployees.length - teamConfirmedCount);

  const canConfirmSelected = useMemo(() => {
    if (!effectiveEmpId || !session) return false;
    if (isAdmin) return true;
    if (isManager) {
      return effectiveEmpId === uid || activeEmp?.managerId === uid || inScope(effectiveEmpId);
    }
    return effectiveEmpId === uid || effectiveEmpId === session.employeeId;
  }, [effectiveEmpId, session, isAdmin, isManager, uid, activeEmp?.managerId, inScope]);

  const handleConfirmEmployee = async (empId: string, customRemarks?: string) => {
    setConfirmingId(empId);
    try {
      const res = await confirmMonthlyAttendance({
        employeeId: empId,
        period: activeMonth,
        remarks: customRemarks,
      });
      if (!res.ok) {
        toast.error(res.error || "Could not confirm attendance");
        return;
      }
      const empName = data.employees.find((e) => e.id === empId)?.name || empId;
      if (res.leaveAllocated?.allocated) {
        toast.success(
          `Monthly attendance confirmed for ${empName} (${monthLabel}) · +1 leave allocated for ${res.leaveAllocated.benefitMonthLabel}!`
        );
      } else {
        toast.success(`Monthly attendance confirmed for ${empName} (${monthLabel})`);
      }
      setRemarks("");
    } finally {
      setConfirmingId(null);
    }
  };

  return (
    <AppShell>
      <div className="space-y-5">
        <PageHeader
          breadcrumb={["Time & Attendance", "Monthly Confirmation"]}
          title="Monthly Attendance Confirmation for Payroll"
          description={
            isEmployee
              ? `Inspect your full ${monthLabel} attendance calendar (punches, late logs, leaves, and week offs) and confirm it for payroll processing.`
              : `Review employees' full ${monthLabel} attendance calendars for payroll. Employees confirm their own attendance; Super Admin, HR, and Managers can confirm any employee in scope.`
          }
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Link href="/attendance">
                <Button variant="outline" size="sm" className="gap-1.5 text-xs">
                  <ArrowLeft className="h-3.5 w-3.5" /> Daily Register
                </Button>
              </Link>
              <Button
                variant="outline"
                size="sm"
                disabled={refreshing}
                onClick={async () => {
                  setRefreshing(true);
                  await Promise.all([refreshAttendance(true), refreshMonthlyConfirmations(activeMonth, true)]);
                  toast.success("Monthly calendar & confirmations synchronized");
                  setRefreshing(false);
                }}
                className="gap-1.5 text-xs"
              >
                <RefreshCw className={cn("h-3.5 w-3.5", refreshing && "animate-spin")} /> Refresh
              </Button>
            </div>
          }
        />

        {/* Month Selector & Last-Day Banner */}
        <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-3.5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 rounded-lg border border-border bg-background p-0.5">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                onClick={() => setActiveMonth((m) => shiftYearMonth(m, -1))}
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <Input
                type="month"
                value={activeMonth}
                onChange={(e) => e.target.value && setActiveMonth(e.target.value)}
                className="h-7 w-[145px] border-0 bg-transparent px-1.5 text-xs font-semibold shadow-none focus-visible:ring-0"
              />
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                onClick={() => setActiveMonth((m) => shiftYearMonth(m, 1))}
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
            {activeMonth !== currentPeriod && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 px-2.5 text-xs text-primary"
                onClick={() => setActiveMonth(currentPeriod)}
              >
                Current Month
              </Button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isLastDayNow && (
              <Badge className="bg-amber-500/15 text-amber-800 border border-amber-500/40 dark:text-amber-200 text-xs">
                Last Day of {monthLabel} · Payroll Cut-off Active
              </Badge>
            )}
            {currentConfirmation ? (
              <Badge className="bg-emerald-500/15 text-emerald-700 border border-emerald-500/40 dark:text-emerald-300 text-xs gap-1">
                <CheckCircle2 className="h-3.5 w-3.5" /> Confirmed by {currentConfirmation.confirmedBy}
              </Badge>
            ) : (
              <Badge className="bg-amber-500/15 text-amber-700 border border-amber-500/40 dark:text-amber-300 text-xs">
                Pending Confirmation
              </Badge>
            )}
          </div>
        </div>

        {/* Team KPIs (Manager / HR Admin / Super Admin) */}
        {!isEmployee && (
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <KpiCard
              label="Total Staff in Scope"
              value={String(scopedEmployees.length)}
              hint={`${monthLabel} payroll cycle`}
              icon={<Users className="h-4 w-4 text-primary" />}
              onClick={() => setConfFilter("all")}
            />
            <KpiCard
              label="Confirmed for Payroll"
              value={`${teamConfirmedCount}/${scopedEmployees.length}`}
              hint="Verified monthly calendars"
              icon={<CheckCircle2 className="h-4 w-4 text-emerald-600" />}
              onClick={() => setConfFilter("confirmed")}
            />
            <KpiCard
              label="Pending Confirmation"
              value={String(teamPendingCount)}
              hint={teamPendingCount > 0 ? "Needs review & sign-off" : "All staff confirmed"}
              icon={<Clock className="h-4 w-4 text-amber-600" />}
              onClick={() => setConfFilter("pending")}
            />
            <KpiCard
              label="Viewing Employee LOP"
              value={`${calendarData.counts.lopDays}d`}
              hint={activeEmp?.name || effectiveEmpId}
              icon={<ShieldCheck className="h-4 w-4 text-indigo-600" />}
            />
          </div>
        )}

        <div className={cn("grid gap-5", !isEmployee ? "xl:grid-cols-12" : "grid-cols-1")}>
          {/* Left Panel: Employee Selector & Quick Confirmation Roster (Manager, HR, Super Admin) */}
          {!isEmployee && (
            <div className="xl:col-span-4 rounded-2xl border border-border bg-card p-4 shadow-sm flex flex-col max-h-[820px]">
              <div className="space-y-3 pb-3 border-b border-border">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-semibold text-foreground">Employees ({filteredTeamRoster.length})</h3>
                    <p className="text-[11px] text-muted-foreground">
                      Select an employee to inspect calendar or confirm directly
                    </p>
                  </div>
                </div>
                <div className="relative">
                  <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={empSearch}
                    onChange={(e) => setEmpSearch(e.target.value)}
                    placeholder="Search name, ID, department..."
                    className="h-8 pl-8 text-xs"
                  />
                </div>
                <div className="flex gap-1.5">
                  {(["all", "pending", "confirmed"] as const).map((f) => (
                    <Button
                      key={f}
                      type="button"
                      size="sm"
                      variant={confFilter === f ? "default" : "outline"}
                      onClick={() => setConfFilter(f)}
                      className="h-7 flex-1 text-[11px] capitalize"
                    >
                      {f}
                    </Button>
                  ))}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto divide-y divide-border/60 pr-1 mt-2 scrollbar-thin">
                {filteredTeamRoster.length === 0 ? (
                  <p className="py-10 text-center text-xs text-muted-foreground">No matching employees.</p>
                ) : (
                  filteredTeamRoster.map((emp) => {
                    const conf = confirmationByEmp.get(emp.id);
                    const isSelected = emp.id === effectiveEmpId;
                    return (
                      <div
                        key={emp.id}
                        onClick={() => {
                          setSelectedEmpId(emp.id);
                          setSelectedDay(null);
                        }}
                        className={cn(
                          "flex items-center justify-between gap-2 rounded-xl px-2.5 py-2.5 cursor-pointer transition-colors my-1",
                          isSelected
                            ? "bg-primary/10 border border-primary/30"
                            : "hover:bg-muted/50 border border-transparent"
                        )}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <EmployeeAvatar id={emp.id} name={emp.name} size={32} />
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-foreground">{emp.name}</p>
                            <p className="truncate text-[11px] text-muted-foreground">
                              {emp.id} · {emp.department}
                            </p>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                          {conf ? (
                            <Badge className="bg-emerald-500/15 text-emerald-700 border border-emerald-500/30 dark:text-emerald-300 text-[10px]">
                              Confirmed
                            </Badge>
                          ) : (
                            <Button
                              size="sm"
                              disabled={confirmingId === emp.id}
                              onClick={() => handleConfirmEmployee(emp.id)}
                              className="h-7 gap-1 bg-emerald-600 px-2 text-[11px] font-semibold text-white hover:bg-emerald-700"
                            >
                              <Check className="h-3 w-3" />
                              {confirmingId === emp.id ? "..." : "Confirm"}
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {/* Right / Main Panel: Full-Month Calendar + Payroll Verification Card */}
          <div className={cn("space-y-4", !isEmployee ? "xl:col-span-8" : "")}>
            {/* Selected Employee Header Card */}
            <div className="rounded-2xl border border-border bg-card p-4 shadow-sm">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-3">
                  <EmployeeAvatar
                    id={effectiveEmpId}
                    name={activeEmp?.name || effectiveEmpId}
                    size={44}
                  />
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-base font-bold text-foreground">
                        {activeEmp?.name || effectiveEmpId}
                      </h2>
                      <Badge variant="outline" className="text-[10px] font-mono">
                        {effectiveEmpId}
                      </Badge>
                      <Badge variant="outline" className="text-[10px]">
                        {activeEmp?.department || "Staff"}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {monthLabel} Calendar · {activeWeekOffPolicy.label}
                    </p>
                  </div>
                </div>

                {currentConfirmation ? (
                  <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-200">
                    <p className="font-bold flex items-center gap-1.5">
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      Confirmed for Payroll
                    </p>
                    <p className="text-[11px] opacity-85">
                      By {currentConfirmation.confirmedBy} ({currentConfirmation.confirmedByRole.replace("_", " ")})
                    </p>
                  </div>
                ) : (
                  <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
                    <p className="font-bold">Awaiting Confirmation</p>
                    <p className="text-[11px] opacity-85">Verify calendar dates below and confirm</p>
                  </div>
                )}
              </div>

              {/* Monthly Stats Strip */}
              <div className="mt-4 grid grid-cols-4 gap-2 sm:grid-cols-8 text-center">
                {[
                  { label: "Present", val: calendarData.counts.present, cls: "text-emerald-600 dark:text-emerald-400" },
                  { label: "Late", val: calendarData.counts.late, cls: "text-amber-600 dark:text-amber-400" },
                  { label: "Half Day", val: calendarData.counts.halfDay, cls: "text-orange-600 dark:text-orange-400" },
                  { label: "Leave", val: calendarData.counts.leave, cls: "text-sky-600 dark:text-sky-400" },
                  { label: "Week Off", val: calendarData.counts.weekOff, cls: "text-indigo-600 dark:text-indigo-400" },
                  { label: "Holiday", val: calendarData.counts.holiday, cls: "text-purple-600 dark:text-purple-400" },
                  { label: "Absent", val: calendarData.counts.absent, cls: "text-rose-600 dark:text-rose-400" },
                  { label: "Est. LOP", val: `${calendarData.counts.lopDays}d`, cls: "text-rose-700 dark:text-rose-300 font-extrabold" },
                ].map((s) => (
                  <div key={s.label} className="rounded-xl border border-border/70 bg-muted/30 px-2 py-2">
                    <p className={cn("text-base font-bold tabular-nums", s.cls)}>{s.val}</p>
                    <p className="text-[10px] font-medium text-muted-foreground">{s.label}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Full Monthly Calendar */}
            <div className="rounded-2xl border border-border bg-card p-3.5 shadow-sm sm:p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                  <CalendarCheck2 className="h-4 w-4 text-primary" /> {monthLabel} Attendance Calendar
                </h3>
                <div className="flex flex-wrap items-center gap-2.5 text-[11px] text-muted-foreground">
                  <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> Present</span>
                  <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-amber-500" /> Late</span>
                  <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-sky-500" /> Leave</span>
                  <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-indigo-500" /> Week Off</span>
                  <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-purple-500" /> Holiday</span>
                  <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-full bg-rose-500" /> Absent / Half</span>
                </div>
              </div>

              <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-semibold text-muted-foreground mb-2">
                {WEEKDAYS.map((w) => (
                  <div key={w} className="py-1">{w}</div>
                ))}
              </div>

              <div className="grid grid-cols-7 gap-1.5">
                {Array.from({ length: calendarData.offset }).map((_, i) => (
                  <div key={`empty-${i}`} className="min-h-[78px] rounded-xl bg-muted/15" />
                ))}
                {calendarData.cells.map((cell) => {
                  const isToday = cell.dateStr === todayIso;
                  const isPicked = activeDayCell?.dateStr === cell.dateStr;
                  const toneMap: Record<string, string> = {
                    Present: "border-emerald-500/30 bg-emerald-500/8 text-emerald-800 dark:text-emerald-200",
                    Late: "border-amber-500/35 bg-amber-500/10 text-amber-800 dark:text-amber-200",
                    "Half Day": "border-orange-500/35 bg-orange-500/10 text-orange-800 dark:text-orange-200",
                    Leave: "border-sky-500/35 bg-sky-500/10 text-sky-800 dark:text-sky-200",
                    "Week Off": "border-indigo-500/25 bg-indigo-500/8 text-indigo-800 dark:text-indigo-200",
                    Holiday: "border-purple-500/30 bg-purple-500/10 text-purple-800 dark:text-purple-200",
                    Absent: "border-rose-500/40 bg-rose-500/10 text-rose-800 dark:text-rose-200",
                    "No Log": "border-border bg-muted/30 text-muted-foreground",
                    Upcoming: "border-border/50 bg-background text-muted-foreground/70",
                  };

                  return (
                    <button
                      key={cell.dateStr}
                      type="button"
                      onClick={() => setSelectedDay(cell.dateStr)}
                      className={cn(
                        "flex min-h-[82px] flex-col justify-between rounded-xl border p-1.5 text-left transition-all hover:shadow-sm",
                        toneMap[cell.status] || "border-border bg-background",
                        isPicked && "ring-2 ring-primary ring-offset-1",
                        isToday && "shadow-xs"
                      )}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className={cn("text-xs font-bold tabular-nums", isToday && "text-primary underline")}>
                          {cell.dayNum}
                        </span>
                        <span className="truncate rounded px-1 py-0.5 text-[9px] font-bold uppercase tracking-tight bg-background/70">
                          {cell.status === "Half Day" ? "Half" : cell.status}
                        </span>
                      </div>

                      <div className="mt-1 space-y-0.5 text-[9px] leading-tight">
                        {cell.record?.checkIn || cell.record?.checkOut ? (
                          <>
                            <p className="truncate font-mono font-semibold">
                              In: {cell.record.checkIn || "—"}
                            </p>
                            <p className="truncate font-mono opacity-85">
                              Out: {cell.record.checkOut || "—"}
                            </p>
                          </>
                        ) : cell.subLabel ? (
                          <p className="truncate font-medium opacity-90">{cell.subLabel}</p>
                        ) : (
                          <p className="opacity-60">—</p>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Selected Day Inspector */}
              {activeDayCell && (
                <div className="mt-4 flex flex-col gap-2 rounded-xl border border-border bg-muted/25 p-3 text-xs sm:flex-row sm:items-center sm:justify-between">
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-foreground">
                        {fmtDate(activeDayCell.dateStr)} ({DAY_FULL[activeDayCell.weekday]})
                      </span>
                      <StatusBadge status={activeDayCell.status === "No Log" || activeDayCell.status === "Upcoming" ? "Pending" : activeDayCell.status} />
                      {activeDayCell.record?.confirmation && (
                        <StatusBadge status={activeDayCell.record.confirmation} />
                      )}
                    </div>
                    <p className="text-[11px] text-muted-foreground flex items-center gap-1.5">
                      <Fingerprint className="h-3.5 w-3.5 text-primary" />
                      {activeDayCell.record
                        ? `In: ${activeDayCell.record.checkIn || "Missing"} · Out: ${activeDayCell.record.checkOut || "Missing"} · Source: ${activeDayCell.record.source} (${activeDayCell.record.deviceUsed || "Terminal"})`
                        : activeDayCell.subLabel || "No biometric log recorded for this date"}
                    </p>
                  </div>

                  <Link href="/attendance">
                    <Button variant="outline" size="sm" className="h-7 gap-1 text-[11px] shrink-0">
                      <HelpCircle className="h-3.5 w-3.5" /> Raise Correction
                    </Button>
                  </Link>
                </div>
              )}
            </div>

            {/* Payroll Verification & Confirm Action Footer */}
            {canConfirmSelected && (
              <div className="rounded-2xl border-2 border-primary/25 bg-card p-5 shadow-sm space-y-4">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                      <ShieldCheck className="h-4 w-4 text-primary" />
                      Payroll Attendance Sign-Off ({monthLabel})
                    </h3>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {isEmployee
                        ? "Confirming locks in your monthly attendance verification for payroll processing."
                        : `Confirm ${activeEmp?.name || effectiveEmpId}'s attendance for ${monthLabel} payroll calculation.`}
                    </p>
                  </div>
                  {currentConfirmation && (
                    <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                      Last confirmed {fmtDate(currentConfirmation.confirmedAt.slice(0, 10))}
                    </span>
                  )}
                </div>

                <div className="flex items-start gap-2.5 rounded-xl border border-border/80 bg-muted/25 p-3">
                  <Checkbox
                    id="verifyCalendarCheck"
                    checked={verifiedChecked}
                    onCheckedChange={(v) => setVerifiedChecked(Boolean(v))}
                    className="mt-0.5"
                  />
                  <label htmlFor="verifyCalendarCheck" className="cursor-pointer text-xs text-foreground leading-relaxed">
                    I have checked every day on the {monthLabel} calendar above (Check-In/Check-Out times, Approved Leaves, Comp-Offs, Week Offs, and estimated LOP: <strong>{calendarData.counts.lopDays}d</strong>) and confirm the attendance data is accurate for payroll.
                  </label>
                </div>

                <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
                  <Input
                    value={remarks}
                    onChange={(e) => setRemarks(e.target.value)}
                    placeholder="Optional payroll verification note / remarks..."
                    className="h-9 text-xs flex-1"
                  />
                  <Button
                    type="button"
                    disabled={!verifiedChecked || confirmingId === effectiveEmpId}
                    onClick={() => handleConfirmEmployee(effectiveEmpId, remarks)}
                    className="h-9 gap-1.5 bg-emerald-600 px-5 text-xs font-semibold text-white hover:bg-emerald-700 shrink-0"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    {confirmingId === effectiveEmpId
                      ? "Confirming..."
                      : currentConfirmation
                      ? "Re-Confirm Attendance for Payroll"
                      : "Confirm Attendance for Payroll"}
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
