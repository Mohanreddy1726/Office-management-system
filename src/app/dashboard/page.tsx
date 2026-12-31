"use client";

import { useMemo, useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  Users, UserCheck, CalendarCheck2, Plane, ClipboardList, HandCoins, UserPlus, Activity,
  Cake, FileClock, Building2, Plus, Upload, FileText, BadgeCheck, Wallet, CalendarClock,
  Briefcase, Package, Megaphone, Bell, Send, LogOut, CalendarDays, Fingerprint, Clock,
  Eye, EyeOff, ChevronRight, CheckCircle2, ShieldCheck, AlertTriangle, Search, Award, Sparkles,
} from "lucide-react";
import { useStore } from "@/lib/data/store";
import type { Employee } from "@/lib/data/types";
import { TODAY, CURRENT_PERIOD } from "@/lib/data/seed";
import { KpiCard, PageHeader, ChartCard, StatusBadge, EmployeeAvatar, EmptyState, Timeline } from "@/components/shared";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { inr, fmtDate, tenure } from "@/lib/format";
import { payslipFor } from "@/lib/payroll";
import { classifyLoginTime, computeEmployeeLeaveSummary, computeWorkedMinutes, evaluateMonthlyAttendancePolicy, getEmployeeWeekOffPolicy, GVK_POLICY } from "@/lib/policies";
import { RequestCompOffDialog } from "@/components/leave/RequestCompOffDialog";
import { CompOffApprovalsCard } from "@/components/leave/CompOffApprovalsCard";
import { MonthlyConfirmBanner } from "@/components/attendance/MonthlyConfirmBanner";
import { AdmsNextFetchTimer } from "@/components/attendance/AdmsNextFetchTimer";
import { SubmitResignationModal } from "@/components/resignation/SubmitResignationModal";
import {
  ResponsiveContainer, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, BarChart, Bar,
  PieChart, Pie, Cell, Legend, AreaChart, Area,
} from "recharts";
import { ROLE_LABELS, DEPARTMENT_LIST } from "@/lib/data/departments";
import { AppShell } from "@/components/shell";

const COLORS = ["#356AE6", "#16845B", "#D98E04", "#5B61D6", "#D64545", "#0E7490"];

export default function DashboardPage() {
  const { session, hydrated } = useStore();
  const router = useRouter();

  useEffect(() => {
    if (hydrated && !session) {
      router.push("/login");
    }
  }, [hydrated, session, router]);

  if (!hydrated || !session) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="flex items-center gap-3">
          <div className="h-6 w-6 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          <span className="text-sm font-medium text-muted-foreground">Loading workspace…</span>
        </div>
      </div>
    );
  }

  return (
    <AppShell>
      <DashboardContent />
    </AppShell>
  );
}

function DashboardContent() {
  const { session, me, data } = useStore();
  if (session?.role === "employee") {
    const emailLower = session.email?.toLowerCase().trim();
    const matched =
      me() ||
      data.employees.find(
        (e) =>
          (session.employeeId && e.id === session.employeeId) ||
          e.id === session.userId ||
          (emailLower &&
            (e.personalEmail?.toLowerCase() === emailLower ||
              e.workEmail?.toLowerCase() === emailLower))
      );

    const currentMe: Employee = matched || {
      id: session.employeeId || session.userId || "EMP",
      name: session.name || "Employee",
      workEmail: session.email || "",
      personalEmail: session.email || "",
      phone: "",
      dob: "",
      gender: "",
      address: "",
      emergencyContact: "",
      joiningDate: new Date().toISOString().slice(0, 10),
      branch: (session.branch as Employee["branch"]) || "Hyderabad",
      department: "Operations",
      team: "Operations",
      designation: "Employee",
      employmentType: "Full-time",
      managerId: null,
      probationMonths: 0,
      status: session.employeeStatus || "Active",
      annualCTC: 0,
      monthlyGross: 0,
      salaryStructureId: "SS-STANDARD",
    };

    return <EmployeeDashboard me={currentMe} />;
  }
  if (session?.role === "manager") return <ManagerDashboard />;
  return <AdminDashboard />;
}

/* ---------- Shared hooks ---------- */

function useBranchEmployees() {
  const { data, prefs } = useStore();
  return useMemo(
    () =>
      data.employees.filter(
        (e) =>
          (prefs.branch === "All Branches" ? true : e.branch === prefs.branch) &&
          e.status !== "Inactive" &&
          e.status !== "Resigned"
      ),
    [data.employees, prefs.branch]
  );
}

/* ---------- Super Admin / HR dashboard ---------- */

function AdminDashboard() {
  const { data, session, me, prefs, pendingDocumentsCount } = useStore();
  const router = useRouter();
  const emps = useBranchEmployees();

  const realTodayIso = useMemo(() => {
    try {
      return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    } catch {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    }
  }, []);

  const realPeriod = realTodayIso.slice(0, 7);

  const greeting = useMemo(() => {
    const h = new Date().getHours();
    if (h < 12) return "Good morning";
    if (h < 17) return "Good afternoon";
    return "Good evening";
  }, []);

  const scopedIds = useMemo(() => new Set(emps.map((e) => e.id)), [emps]);

  const todayAtt = useMemo(
    () => data.attendance.filter((a) => a.date === realTodayIso && scopedIds.has(a.employeeId)),
    [data.attendance, realTodayIso, scopedIds]
  );

  const present = todayAtt.filter((a) => ["Present", "Late"].includes(a.status)).length;
  const lateCount = todayAtt.filter((a) => a.status === "Late").length;
  const halfDayCount = todayAtt.filter((a) => a.status === "Half Day").length;
  const absentCount = todayAtt.filter((a) => a.status === "Absent").length;
  const onLeave = todayAtt.filter((a) => a.status === "Leave").length;
  const missedPunch = todayAtt.filter((a) => Boolean(a.exception) || (!a.checkIn && Boolean(a.checkOut)));

  const pendingConfirm = useMemo(
    () =>
      data.attendance.filter(
        (a) => a.confirmation.startsWith("Awaiting") && scopedIds.has(a.employeeId)
      ).length,
    [data.attendance, scopedIds]
  );

  const pendingLeaves = useMemo(
    () =>
      data.leaves.filter(
        (l) =>
          ["Submitted", "Manager Review", "HR Review", "Pending", "Pending Review"].includes(l.status) &&
          scopedIds.has(l.employeeId)
      ),
    [data.leaves, scopedIds]
  );

  const pendingCompOffs = useMemo(
    () =>
      (data.compOffRequests || []).filter(
        (c) => c.status === "Pending" && scopedIds.has(c.employeeId)
      ),
    [data.compOffRequests, scopedIds]
  );

  const pendingCorr = useMemo(
    () =>
      data.corrections.filter(
        (c) => ["Awaiting Manager", "Awaiting HR"].includes(c.status) && scopedIds.has(c.employeeId)
      ),
    [data.corrections, scopedIds]
  );

  const pendingVerifyDocs = useMemo(
    () =>
      data.documents.filter(
        (d) => Boolean(d.ownerId) && d.status === "Pending Verification" && scopedIds.has(d.ownerId!)
      ),
    [data.documents, scopedIds]
  );

  const pendingDocsTotal = Math.max(pendingDocumentsCount, pendingVerifyDocs.length);
  const currentRun =
    data.payrollRuns.find((r) => r.period === realPeriod) ||
    data.payrollRuns.find((r) => r.period === CURRENT_PERIOD);
  const estimatedMonthlyPayroll = useMemo(
    () => emps.reduce((sum, e) => sum + (Number(e.monthlyGross) || 0), 0),
    [emps]
  );
  const displayPayrollAmount =
    currentRun?.period === realPeriod && currentRun.gross > 0
      ? currentRun.gross
      : estimatedMonthlyPayroll;

  const active = emps.filter((e) => e.status === "Active").length;
  const probation = emps.filter((e) => e.status === "Probation").slice(0, 5);
  const pendingStaffCount = data.employees.filter((e) => e.status === "Pending Verification").length;

  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);

  // Dynamic last 6 months headcount trend
  const headcountTrend = useMemo(() => {
    const baseYear = Number(realTodayIso.slice(0, 4)) || 2026;
    const baseMonth = (Number(realTodayIso.slice(5, 7)) || 1) - 1;
    const out: { month: string; headcount: number }[] = [];
    for (let offset = 5; offset >= 0; offset--) {
      const dt = new Date(Date.UTC(baseYear, baseMonth - offset, 1));
      const endOfMonth = new Date(Date.UTC(dt.getUTCFullYear(), dt.getUTCMonth() + 1, 0));
      const label = dt.toLocaleDateString("en-IN", { month: "short", timeZone: "UTC" });
      const count = emps.filter((e) => {
        if (!e.joiningDate) return true;
        const j = new Date(e.joiningDate + "T00:00:00Z");
        return !Number.isNaN(j.getTime()) && j <= endOfMonth;
      }).length;
      out.push({ month: label, headcount: count });
    }
    return out;
  }, [emps, realTodayIso]);

  const deptData = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of emps) map.set(e.department || "General", (map.get(e.department || "General") ?? 0) + 1);
    return Array.from(map.entries()).map(([name, value]) => ({ name, value }));
  }, [emps]);

  const attDonut = useMemo(
    () =>
      [
        { name: "Present", value: present - lateCount },
        { name: "Late", value: lateCount },
        { name: "Half Day", value: halfDayCount },
        { name: "On Leave", value: onLeave },
        { name: "Absent", value: absentCount },
      ].filter((d) => d.value > 0),
    [present, lateCount, halfDayCount, onLeave, absentCount]
  );

  const payrollBars = data.payrollRuns.map((r) => ({
    period: r.period,
    Gross: r.gross,
    Net: r.net,
  }));

  const pendingApprovals = useMemo(() => {
    const items = pendingLeaves.map((l) => ({
      kind: "Leave",
      empId: l.employeeId,
      label: nameOf(data, l.employeeId),
      sub: `${l.type} · ${fmtDate(l.startDate)} (${l.days}d)`,
      status: l.status,
      link: "/leave?tab=approvals",
    }));
    const corr = pendingCorr.map((c) => ({
      kind: "Correction",
      empId: c.employeeId,
      label: nameOf(data, c.employeeId),
      sub: `Attendance correction · ${fmtDate(c.date)}`,
      status: c.status,
      link: "/attendance?tab=corrections",
    }));
    const docs = pendingVerifyDocs.map((d) => ({
      kind: "Document",
      empId: d.ownerId || "",
      label: nameOf(data, d.ownerId || ""),
      sub: `Verify: ${d.name}`,
      status: d.status,
      link: "/documents?tab=pending",
    }));
    return [...items, ...corr, ...docs].slice(0, 8);
  }, [pendingLeaves, pendingCorr, pendingVerifyDocs, data]);

  const todayExceptions = useMemo(
    () =>
      todayAtt
        .filter(
          (a) =>
            Boolean(a.exception) ||
            (!a.checkIn && Boolean(a.checkOut)) ||
            a.status === "Absent" ||
            a.status === "Half Day" ||
            a.status === "Late"
        )
        .slice(0, 8),
    [todayAtt]
  );

  const expiring = useMemo(
    () =>
      data.documents
        .filter((d) => d.expiresAt)
        .filter((d) => {
          const diff =
            (new Date(d.expiresAt! + "T00:00:00Z").getTime() -
              new Date(realTodayIso + "T00:00:00Z").getTime()) /
            86400000;
          return !Number.isNaN(diff) && diff < 60;
        })
        .slice(0, 5),
    [data.documents, realTodayIso]
  );

  const branchCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const e of data.employees) {
      if (e.status === "Inactive" || e.status === "Resigned") continue;
      map.set(e.branch || "Headquarters", (map.get(e.branch || "Headquarters") ?? 0) + 1);
    }
    return Array.from(map.entries());
  }, [data.employees]);

  const unreadNotifs = data.notifications.filter((n) => !n.read).length;
  const adminEmp = me();
  const adminUid = session?.employeeId || session?.userId || adminEmp?.id || "";
  const adminFullName = adminEmp?.name || session?.name || (session?.role === "super_admin" ? "Super Admin" : "HR Admin");
  const adminFirstName = adminFullName.split(" ")[0];
  const isSuperAdmin = session?.role === "super_admin";
  const totalPendingActions = pendingLeaves.length + pendingCompOffs.length + pendingCorr.length + pendingDocsTotal;

  const quickActions = [
    {
      label: "Add Biometric",
      sub: missedPunch.length > 0 ? `${missedPunch.length} missed punch` : "Manual punch",
      icon: Fingerprint,
      tone: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
      onClick: () => router.push("/attendance?open=manual"),
    },
    {
      label: "Approvals",
      sub:
        pendingLeaves.length + pendingCompOffs.length + pendingCorr.length > 0
          ? `${pendingLeaves.length + pendingCompOffs.length + pendingCorr.length} waiting`
          : "Leave & comp-off",
      icon: BadgeCheck,
      tone: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
      onClick: () => router.push(pendingCompOffs.length > 0 && pendingLeaves.length === 0 ? "/leave?tab=compoff" : "/leave?tab=approvals"),
    },
    {
      label: "Verify Docs",
      sub: pendingDocsTotal > 0 ? `${pendingDocsTotal} pending HR` : "All verified",
      icon: FileText,
      tone: "bg-blue-500/10 text-blue-600 dark:text-blue-400",
      onClick: () => router.push("/documents?tab=pending"),
    },
    {
      label: "Payroll",
      sub: inr(displayPayrollAmount, { compact: true }) + " est.",
      icon: Wallet,
      tone: "bg-indigo-500/10 text-indigo-600 dark:text-indigo-400",
      onClick: () => router.push("/payroll"),
    },
  ];

  return (
    <div className="space-y-4 sm:space-y-5">
      <MonthlyConfirmBanner todayIso={realTodayIso} scopedEmployeeIds={scopedIds} targetEmployeeId={adminUid} />

      {/* Mobile-First HR / Admin Hero Card */}
      <div className="relative overflow-hidden rounded-2xl border border-primary/15 bg-gradient-to-br from-primary/10 via-card to-emerald-500/5 p-4 shadow-sm sm:p-5">
        <div className="flex flex-col gap-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3.5">
            <EmployeeAvatar id={adminUid || "ADM"} name={adminFullName} size={50} />
            <div className="min-w-0">
              <p className="text-[11px] font-medium uppercase tracking-wider text-primary">
                {fmtDate(realTodayIso)} · {isSuperAdmin ? "Super Admin" : "HR Operations"}
              </p>
              <h1 className="truncate text-xl font-bold tracking-tight text-foreground sm:text-2xl">
                {greeting}, {adminFirstName}
              </h1>
              <p className="mt-0.5 truncate text-xs text-muted-foreground">
                {emps.length} workforce members ({prefs.branch}) · {present} present today
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <Badge variant="outline" className="bg-background/70 text-[10px] font-medium">
                  {active} Active · {probation.length} Probation
                </Badge>
                <AdmsNextFetchTimer className="h-6 bg-background/80 px-2 py-0 text-[10px]" />
                {pendingStaffCount > 0 && (
                  <Badge variant="outline" className="border-amber-500/40 bg-amber-500/10 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                    {pendingStaffCount} Onboarding Pending
                  </Badge>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-center">
            {unreadNotifs > 0 && (
              <Button
                size="sm"
                variant="outline"
                className="h-8 gap-1.5 rounded-xl bg-background/80 text-xs font-medium"
                onClick={() => router.push("/notifications")}
              >
                <Bell className="h-3.5 w-3.5 text-primary" />
                {unreadNotifs} alert{unreadNotifs > 1 ? "s" : ""}
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              className="h-8 gap-1 rounded-xl bg-background/80 text-xs font-medium"
              onClick={() => router.push("/employees")}
            >
              Directory <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </div>

      {/* Tactile 2x2 Mobile Quick Actions */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
        {quickActions.map((act) => {
          const Icon = act.icon;
          return (
            <button
              key={act.label}
              onClick={act.onClick}
              className="group flex items-center gap-3 rounded-2xl border border-border bg-card p-3 text-left shadow-xs transition-all hover:border-primary/30 hover:shadow-sm active:scale-[0.98]"
            >
              <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${act.tone}`}>
                <Icon className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-foreground sm:text-[13px]">{act.label}</p>
                <p className="truncate text-[11px] text-muted-foreground">{act.sub}</p>
              </div>
            </button>
          );
        })}
      </div>

      {/* 2x2 Mobile KPI Grid */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3 xl:grid-cols-4">
        <KpiCard
          label="Total Workforce"
          value={String(emps.length)}
          hint={`${active} active · ${data.joiners.length} joiners`}
          icon={<Users className="h-4 w-4 text-primary" />}
          onClick={() => router.push("/employees")}
        />
        <KpiCard
          label="Present Today"
          value={`${present}/${emps.length}`}
          hint={`${Math.round((present / Math.max(1, emps.length)) * 100)}% · ${lateCount} late`}
          icon={<UserCheck className="h-4 w-4 text-emerald-600" />}
          onClick={() => router.push("/attendance")}
        />
        <KpiCard
          label="Pending HR Action"
          value={String(totalPendingActions)}
          hint={`${pendingLeaves.length} leave · ${pendingCompOffs.length} comp-off · ${pendingCorr.length} corr`}
          icon={<BadgeCheck className="h-4 w-4 text-amber-600" />}
          onClick={() => router.push(pendingCompOffs.length > 0 && pendingLeaves.length === 0 ? "/leave?tab=compoff" : "/leave?tab=approvals")}
        />
        <KpiCard
          label="Leave / Absent"
          value={String(onLeave + absentCount)}
          hint={`${onLeave} leave · ${absentCount} abs · ${missedPunch.length} missed`}
          icon={<AlertTriangle className="h-4 w-4 text-rose-500" />}
          onClick={() => router.push("/attendance")}
        />
      </div>

      {/* Priority HR Action Queues (Above Charts on Mobile) */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <Card className="overflow-hidden rounded-2xl border-border shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 border-b border-border/70 bg-muted/20 px-4 py-3">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <BadgeCheck className="h-4 w-4 text-primary" /> HR Approval &amp; Verification Queue
            </CardTitle>
            {totalPendingActions > 0 && (
              <Badge variant="outline" className="border-amber-500/40 bg-amber-500/10 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                {totalPendingActions} pending
              </Badge>
            )}
          </CardHeader>
          <CardContent className="max-h-[290px] divide-y divide-border/60 overflow-y-auto p-2 scrollbar-thin">
            {pendingApprovals.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-8 text-center">
                <CheckCircle2 className="mb-1.5 h-8 w-8 text-emerald-500/80" />
                <p className="text-xs font-semibold text-foreground">All HR Queues Clear</p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">No leave, correction, or document approvals waiting.</p>
              </div>
            ) : (
              pendingApprovals.map((p, i) => (
                <button
                  key={`${p.kind}-${p.empId}-${i}`}
                  onClick={() => router.push(p.link)}
                  className="flex w-full items-center justify-between gap-2.5 rounded-xl px-2.5 py-2 text-left hover:bg-muted/50 transition-colors"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <EmployeeAvatar id={p.empId || "HR"} name={p.label} size={30} />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-foreground">{p.label}</p>
                      <p className="truncate text-[11px] text-muted-foreground">{p.sub}</p>
                    </div>
                  </div>
                  <Badge variant="outline" className="shrink-0 text-[10px]">
                    {p.kind}
                  </Badge>
                </button>
              ))
            )}
          </CardContent>
        </Card>

        <Card className="overflow-hidden rounded-2xl border-border shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 border-b border-border/70 bg-muted/20 px-4 py-3">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <AlertTriangle className="h-4 w-4 text-amber-500" /> Today&apos;s Attendance Exceptions
            </CardTitle>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 gap-1 px-2 text-xs text-primary hover:text-primary"
              onClick={() => router.push("/attendance")}
            >
              Register <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </CardHeader>
          <CardContent className="max-h-[290px] divide-y divide-border/60 overflow-y-auto p-2 scrollbar-thin">
            {todayExceptions.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-8 text-center">
                <CheckCircle2 className="mb-1.5 h-8 w-8 text-emerald-500/80" />
                <p className="text-xs font-semibold text-foreground">No Attendance Exceptions Today</p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  All {present} present staff scanned on time ({pendingConfirm} awaiting confirm).
                </p>
              </div>
            ) : (
              todayExceptions.map((a) => (
                <button
                  key={a.id}
                  onClick={() => router.push("/attendance")}
                  className="flex w-full items-center justify-between gap-2.5 rounded-xl px-2.5 py-2 text-left hover:bg-muted/50 transition-colors"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <EmployeeAvatar id={a.employeeId} name={nameOf(data, a.employeeId)} size={30} />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-foreground">{nameOf(data, a.employeeId)}</p>
                      <p className="truncate text-[11px] text-muted-foreground">
                        In: {a.checkIn || (a.exception === "Missed Check-In" ? "Missing" : "—")} · Out: {a.checkOut || "—"}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {a.exception && (
                      <span className="hidden sm:inline-flex rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                        {a.exception}
                      </span>
                    )}
                    <StatusBadge status={a.status} />
                  </div>
                </button>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* Dedicated Comp-Off Credits & Approvals Section (HR Admin & Super Admin) */}
      <CompOffApprovalsCard scopedIds={scopedIds} maxItems={6} title="Comp-Offs & Approvals" />

      {/* Analytics Row 1 */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <ChartCard title="Headcount trend" subtitle="Last 6 months" className="xl:col-span-2">
          {mounted ? (
            <ResponsiveContainer width="100%" height={210}>
              <LineChart data={headcountTrend} margin={{ top: 5, right: 10, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                <XAxis dataKey="month" tick={{ fontSize: 11 }} stroke="hsl(var(--muted-foreground))" />
                <YAxis tick={{ fontSize: 11 }} stroke="hsl(var(--muted-foreground))" />
                <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8 }} />
                <Line type="monotone" dataKey="headcount" stroke="#356AE6" strokeWidth={2} dot={{ r: 3 }} />
              </LineChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-[210px] w-full animate-pulse rounded bg-muted/40" />
          )}
        </ChartCard>
        <ChartCard title="Attendance today" subtitle={`Status distribution (${fmtDate(realTodayIso)})`}>
          {mounted ? (
            attDonut.length === 0 ? (
              <div className="flex h-[210px] items-center justify-center text-xs text-muted-foreground">
                No attendance logs recorded for today yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height={210}>
                <PieChart>
                  <Pie
                    data={attDonut}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={52}
                    outerRadius={80}
                    paddingAngle={2}
                  >
                    {attDonut.map((_, i) => (
                      <Cell key={i} fill={COLORS[i % COLORS.length]} />
                    ))}
                  </Pie>
                  <Legend iconSize={8} wrapperStyle={{ fontSize: 11 }} />
                  <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8 }} />
                </PieChart>
              </ResponsiveContainer>
            )
          ) : (
            <div className="h-[210px] w-full animate-pulse rounded bg-muted/40" />
          )}
        </ChartCard>
      </div>

      {/* Analytics Row 2 */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <ChartCard title="Department distribution" subtitle="Active staff by department">
          {mounted ? (
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={deptData} layout="vertical" margin={{ left: 10, right: 10 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" horizontal={false} />
                <XAxis type="number" hide />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={110}
                  tick={{ fontSize: 10 }}
                  stroke="hsl(var(--muted-foreground))"
                />
                <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8 }} />
                <Bar dataKey="value" fill="#356AE6" radius={[0, 4, 4, 0]} barSize={14} />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-[200px] w-full animate-pulse rounded bg-muted/40" />
          )}
        </ChartCard>
        <ChartCard title="Monthly payroll" subtitle={`Est. ${realPeriod}: ${inr(displayPayrollAmount, { compact: true })}`}>
          {mounted ? (
            <ResponsiveContainer width="100%" height={200}>
              <BarChart data={payrollBars} margin={{ left: -10, right: 10 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                <XAxis dataKey="period" tick={{ fontSize: 11 }} stroke="hsl(var(--muted-foreground))" />
                <YAxis
                  tick={{ fontSize: 10 }}
                  tickFormatter={(v) => `${Math.round(v / 100000)}L`}
                  stroke="hsl(var(--muted-foreground))"
                />
                <Tooltip formatter={(v) => inr(Number(v))} contentStyle={{ fontSize: 12, borderRadius: 8 }} />
                <Bar dataKey="Gross" fill="#356AE6" radius={[4, 4, 0, 0]} barSize={18} />
                <Bar dataKey="Net" fill="#16845B" radius={[4, 4, 0, 0]} barSize={18} />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="h-[200px] w-full animate-pulse rounded bg-muted/40" />
          )}
        </ChartCard>
        <Card className="rounded-2xl border-border shadow-sm">
          <CardHeader className="border-b border-border/70 bg-muted/20 px-4 py-3">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <Building2 className="h-4 w-4 text-primary" /> Branch-wise headcount
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5 p-4">
            {branchCounts.map(([b, c]) => (
              <div key={b}>
                <div className="mb-1 flex justify-between text-xs">
                  <span className="font-medium text-foreground">{b}</span>
                  <span className="text-muted-foreground">{c}</span>
                </div>
                <Progress value={(c / Math.max(1, emps.length)) * 100} className="h-1.5" />
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      {/* HR People Milestones, Expiring Docs, Onboarding & Recent Activity */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <AllEmployeeBirthdaysCard employees={data.employees} todayIso={realTodayIso} />
        <Card className="rounded-2xl border-border shadow-sm">
          <CardHeader className="border-b border-border/70 bg-muted/20 px-4 py-3">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <CalendarClock className="h-4 w-4 text-primary" /> Probation &amp; Expiring Docs
            </CardTitle>
          </CardHeader>
          <CardContent className="p-2">
            {probation.length === 0 && expiring.length === 0 ? (
              <EmptyState title="No probation or expiring docs" />
            ) : (
              <>
                {probation.map((e) => (
                  <div key={e.id} className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5">
                    <span className="flex min-w-0 items-center gap-2.5">
                      <EmployeeAvatar id={e.id} name={e.name} size={26} />
                      <span className="min-w-0 truncate text-xs font-medium">{e.name}</span>
                    </span>
                    <span className="shrink-0 text-[11px] text-muted-foreground">
                      {e.joiningDate ? fmtDate(endOfProbation(e.joiningDate, e.probationMonths)) : "Probation"}
                    </span>
                  </div>
                ))}
                {expiring.map((d) => (
                  <div key={d.id} className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5">
                    <span className="min-w-0 truncate text-xs font-medium text-amber-700 dark:text-amber-300">
                      {d.name}
                    </span>
                    <span className="shrink-0 text-[11px] text-muted-foreground">
                      Exp {fmtDate(d.expiresAt!)}
                    </span>
                  </div>
                ))}
              </>
            )}
          </CardContent>
        </Card>
        <Card className="rounded-2xl border-border shadow-sm">
          <CardHeader className="border-b border-border/70 bg-muted/20 px-4 py-3">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <Activity className="h-4 w-4 text-primary" /> Onboarding, Exit &amp; Activity
            </CardTitle>
          </CardHeader>
          <CardContent className="max-h-[240px] overflow-y-auto p-3 scrollbar-thin">
            {data.joiners.map((j) => (
              <div key={j.id} className="flex items-center justify-between gap-2 rounded-md px-1 py-1.5">
                <span className="min-w-0 truncate text-xs font-medium">
                  {j.name} joining {j.department}
                </span>
                <span className="shrink-0 text-[11px] text-muted-foreground">{fmtDate(j.joiningDate)}</span>
              </div>
            ))}
            {data.resignations.map((r) => (
              <div key={r.id} className="flex items-center justify-between gap-2 rounded-md px-1 py-1.5">
                <span className="min-w-0 truncate text-xs font-medium">
                  {nameOf(data, r.employeeId)} — notice period
                </span>
                <StatusBadge status={r.status} />
              </div>
            ))}
            <div className="mt-2">
              <Timeline
                items={data.audit.slice(0, 5).map((a) => ({
                  at: a.timestamp,
                  title: a.action,
                  by: a.user,
                  note: a.record,
                }))}
              />
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function endOfProbation(joining: string, months: number) {
  const d = new Date(joining + "T00:00:00Z");
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
}

function nameOf(d: { employees: { id: string; name: string }[] }, id: string) {
  return d.employees.find((e) => e.id === id)?.name ?? id;
}

function AllEmployeeBirthdaysCard({
  employees,
  todayIso,
  layout = "list",
}: {
  employees: Employee[];
  todayIso: string;
  layout?: "list" | "grid";
}) {
  const [filterMode, setFilterMode] = useState<"all" | "month">("all");
  const [searchQuery, setSearchQuery] = useState("");

  const { rows, todayCount, thisMonthCount, currentMonthLabel } = useMemo(() => {
    const todayDate = new Date(todayIso + "T00:00:00Z");
    const baseToday = Number.isNaN(todayDate.getTime()) ? new Date() : todayDate;
    const ty = baseToday.getUTCFullYear();
    const tm = baseToday.getUTCMonth();
    const td = baseToday.getUTCDate();
    const todayMidnight = Date.UTC(ty, tm, td);
    const monthLabel = new Date(Date.UTC(ty, tm, 1)).toLocaleDateString("en-IN", {
      month: "short",
      timeZone: "UTC",
    });

    type BirthdayItem = {
      emp: Employee;
      hasDob: boolean;
      dateLabel: string;
      daysUntil: number;
      isThisMonth: boolean;
    };

    const items: BirthdayItem[] = employees
      .filter((e) => e.status !== "Inactive" && e.status !== "Resigned")
      .map((emp) => {
        const rawDob = (emp.dob || "").trim().slice(0, 10);
        const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(rawDob);
        if (!m) {
          return {
            emp,
            hasDob: false,
            dateLabel: "DOB not set",
            daysUntil: Number.MAX_SAFE_INTEGER,
            isThisMonth: false,
          };
        }
        const bMonth = Number(m[2]) - 1;
        const bDay = Number(m[3]);
        if (bMonth < 0 || bMonth > 11 || bDay < 1 || bDay > 31) {
          return {
            emp,
            hasDob: false,
            dateLabel: "DOB not set",
            daysUntil: Number.MAX_SAFE_INTEGER,
            isThisMonth: false,
          };
        }

        let nextTs = Date.UTC(ty, bMonth, bDay);
        if (nextTs < todayMidnight) {
          nextTs = Date.UTC(ty + 1, bMonth, bDay);
        }
        const daysUntil = Math.round((nextTs - todayMidnight) / 86400000);
        const dateLabel = new Date(Date.UTC(2000, bMonth, bDay)).toLocaleDateString("en-IN", {
          day: "numeric",
          month: "short",
          timeZone: "UTC",
        });

        return {
          emp,
          hasDob: true,
          dateLabel,
          daysUntil,
          isThisMonth: bMonth === tm,
        };
      })
      .sort((a, b) => {
        if (a.daysUntil !== b.daysUntil) return a.daysUntil - b.daysUntil;
        return a.emp.name.localeCompare(b.emp.name);
      });

    return {
      rows: items,
      todayCount: items.filter((i) => i.hasDob && i.daysUntil === 0).length,
      thisMonthCount: items.filter((i) => i.hasDob && i.isThisMonth).length,
      currentMonthLabel: monthLabel,
    };
  }, [employees, todayIso]);

  const visibleRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rows.filter((item) => {
      if (filterMode === "month" && !item.isThisMonth) return false;
      if (!q) return true;
      return (
        item.emp.name.toLowerCase().includes(q) ||
        (item.emp.department || "").toLowerCase().includes(q) ||
        item.dateLabel.toLowerCase().includes(q)
      );
    });
  }, [rows, filterMode, searchQuery]);

  return (
    <Card className="overflow-hidden rounded-2xl border-border shadow-sm">
      <CardHeader className="space-y-2 border-b border-border/70 bg-muted/20 px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-2 text-sm font-semibold">
            <Cake className="h-4 w-4 text-primary" />
            <span>Employee Birthdays</span>
            <Badge variant="secondary" className="px-1.5 py-0 text-[10px] font-semibold">
              {rows.length}
            </Badge>
            {todayCount > 0 && (
              <Badge className="bg-rose-500/15 px-1.5 py-0 text-[10px] font-semibold text-rose-600 hover:bg-rose-500/15 dark:text-rose-400">
                {todayCount} Today
              </Badge>
            )}
          </CardTitle>

          <div className="inline-flex items-center rounded-lg border border-border bg-background/80 p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => setFilterMode("all")}
              className={`rounded-md px-2 py-0.5 font-medium transition ${
                filterMode === "all"
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              All ({rows.length})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode("month")}
              className={`rounded-md px-2 py-0.5 font-medium transition ${
                filterMode === "month"
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {currentMonthLabel} ({thisMonthCount})
            </button>
          </div>
        </div>

        {rows.length > 6 && (
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search employee or month (e.g. Nov)..."
              className="h-8 w-full rounded-lg border border-border bg-background pl-8 pr-3 text-xs outline-none transition focus:border-primary"
            />
          </div>
        )}
      </CardHeader>

      <CardContent className="max-h-[280px] overflow-y-auto p-3 scrollbar-thin">
        {visibleRows.length === 0 ? (
          <p className="py-6 text-center text-xs text-muted-foreground">
            {filterMode === "month"
              ? `No employee birthdays in ${currentMonthLabel}.`
              : "No matching employees found."}
          </p>
        ) : (
          <div
            className={
              layout === "grid"
                ? "grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3"
                : "space-y-1.5"
            }
          >
            {visibleRows.map(({ emp, hasDob, dateLabel, daysUntil, isThisMonth }) => {
              const isToday = hasDob && daysUntil === 0;
              const isTomorrow = hasDob && daysUntil === 1;
              return (
                <div
                  key={emp.id}
                  className={`flex items-center justify-between gap-2.5 rounded-xl border px-2.5 py-2 transition ${
                    isToday
                      ? "border-rose-300/70 bg-rose-500/5 dark:border-rose-500/30"
                      : isThisMonth
                      ? "border-primary/20 bg-primary/[0.03]"
                      : "border-border/60 bg-background/60"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <EmployeeAvatar id={emp.id} name={emp.name} avatarUrl={emp.avatarUrl} size={30} />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-foreground">{emp.name}</p>
                      <p className="truncate text-[10px] text-muted-foreground">
                        {[emp.department, emp.branch].filter(Boolean).join(" · ") || emp.designation}
                      </p>
                    </div>
                  </div>

                  <div className="shrink-0 text-right">
                    <p
                      className={`text-[11px] font-semibold ${
                        isToday
                          ? "text-rose-600 dark:text-rose-400"
                          : hasDob
                          ? "text-foreground"
                          : "text-muted-foreground"
                      }`}
                    >
                      {dateLabel}
                    </p>
                    {hasDob && (
                      <span
                        className={`inline-block rounded-full px-1.5 py-0.5 text-[9px] font-semibold ${
                          isToday
                            ? "bg-rose-500/15 text-rose-600 dark:text-rose-400"
                            : isTomorrow
                            ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                            : "bg-muted text-muted-foreground"
                        }`}
                      >
                        {isToday ? "Today" : isTomorrow ? "Tomorrow" : `In ${daysUntil}d`}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/* ---------- Manager dashboard ---------- */

function ManagerDashboard() {
  const { data, session, me, prefs } = useStore();
  const router = useRouter();

  const realTodayIso = useMemo(() => {
    try {
      return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    } catch {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    }
  }, []);

  const greeting = useMemo(() => {
    const h = new Date().getHours();
    if (h < 12) return "Good morning";
    if (h < 17) return "Good afternoon";
    return "Good evening";
  }, []);

  const managerEmp = me();
  const managerUid = session?.employeeId || session?.userId || managerEmp?.id || "";

  const team = useMemo(
    () =>
      data.employees.filter(
        (e) =>
          e.managerId === managerUid &&
          e.status !== "Inactive" &&
          e.status !== "Resigned" &&
          (prefs.branch === "All Branches" ? true : e.branch === prefs.branch)
      ),
    [data.employees, managerUid, prefs.branch]
  );
  const teamIds = useMemo(() => new Set(team.map((t) => t.id)), [team]);

  const teamToday = useMemo(
    () => data.attendance.filter((a) => a.date === realTodayIso && teamIds.has(a.employeeId)),
    [data.attendance, realTodayIso, teamIds]
  );

  const myTodayRec = useMemo(
    () => data.attendance.find((a) => a.employeeId === managerUid && a.date === realTodayIso),
    [data.attendance, managerUid, realTodayIso]
  );

  const present = teamToday.filter((a) => ["Present", "Late"].includes(a.status)).length;
  const late = teamToday.filter((a) => a.status === "Late").length;
  const halfDay = teamToday.filter((a) => a.status === "Half Day").length;
  const absent = teamToday.filter((a) => a.status === "Absent").length;
  const onLeave = teamToday.filter((a) => a.status === "Leave").length;
  const missedPunch = teamToday.filter((a) => Boolean(a.exception) || (!a.checkIn && Boolean(a.checkOut)));
  const notScanned = Math.max(0, team.length - teamToday.length);

  const pendingLeaves = useMemo(
    () =>
      data.leaves.filter(
        (l) => ["Submitted", "Manager Review"].includes(l.status) && teamIds.has(l.employeeId)
      ),
    [data.leaves, teamIds]
  );
  const pendingCompOffs = useMemo(
    () =>
      (data.compOffRequests || []).filter(
        (c) => c.status === "Pending" && teamIds.has(c.employeeId)
      ),
    [data.compOffRequests, teamIds]
  );
  const pendingCorr = useMemo(
    () =>
      data.corrections.filter(
        (c) => c.status === "Awaiting Manager" && teamIds.has(c.employeeId)
      ),
    [data.corrections, teamIds]
  );
  const pendingAttConfirm = useMemo(
    () =>
      data.attendance.filter(
        (a) => a.confirmation === "Awaiting Manager" && teamIds.has(a.employeeId)
      ),
    [data.attendance, teamIds]
  );
  const totalPending = pendingLeaves.length + pendingCompOffs.length + pendingCorr.length + pendingAttConfirm.length;

  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);

  const trend = useMemo(() => {
    const dates = [
      ...new Set(
        data.attendance
          .filter((a) => teamIds.has(a.employeeId) && !["Week Off", "Holiday"].includes(a.status))
          .map((a) => a.date)
      ),
    ]
      .sort()
      .slice(-14);
    return dates.map((d) => {
      const rows = data.attendance.filter((a) => a.date === d && teamIds.has(a.employeeId));
      const p = rows.filter((a) => ["Present", "Late"].includes(a.status)).length;
      return {
        date: d.slice(5),
        present: p,
        strength: rows.length ? Math.round((p / rows.length) * 100) : 0,
      };
    });
  }, [data.attendance, teamIds]);

  const upcomingLeaves = useMemo(
    () =>
      data.leaves
        .filter(
          (l) =>
            ["Approved", "Manager Review", "HR Review", "Submitted"].includes(l.status) &&
            teamIds.has(l.employeeId) &&
            l.startDate >= realTodayIso
        )
        .sort((a, b) => a.startDate.localeCompare(b.startDate))
        .slice(0, 6),
    [data.leaves, teamIds, realTodayIso]
  );

  const teamRosterToday = useMemo(() => {
    const recMap = new Map(teamToday.map((r) => [r.employeeId, r]));
    return team
      .map((member) => ({ member, rec: recMap.get(member.id) }))
      .sort((a, b) => {
        const score = (rec?: (typeof teamToday)[number]) => {
          if (rec?.exception || (rec && !rec.checkIn && rec.checkOut)) return 0;
          if (!rec) return 1;
          if (rec.status === "Half Day" || rec.status === "Late") return 2;
          if (rec.status === "Present") return 3;
          return 4;
        };
        return score(a.rec) - score(b.rec) || a.member.name.localeCompare(b.member.name);
      });
  }, [team, teamToday]);

  const visibleAnnouncements = useMemo(() => {
    const myBranch = (managerEmp?.branch || session?.branch || "").toLowerCase();
    const myDept = (managerEmp?.department || "").toLowerCase();
    return data.announcements
      .filter((ann) => {
        const aud = (ann.audience || "All Employees").toLowerCase().trim();
        if (!aud || aud === "all employees" || aud === "all" || aud === "managers only") return true;
        const scope = (ann.scope || "").toLowerCase().trim();
        if (aud.includes("branch")) return !scope || myBranch.includes(scope) || scope.includes(myBranch);
        if (aud.includes("dept") || aud.includes("department")) return !scope || myDept.includes(scope) || scope.includes(myDept);
        return true;
      })
      .slice(0, 4);
  }, [data.announcements, managerEmp, session]);

  const unreadNotifs = data.notifications.filter((n) => !n.read).length;
  const managerName = managerEmp?.name || session?.name || "Manager";
  const firstName = managerName.split(" ")[0];

  const quickActions = [
    {
      label: "Team Attendance",
      sub: `${present}/${team.length} present`,
      icon: CalendarCheck2,
      tone: "bg-blue-500/10 text-blue-600 dark:text-blue-400",
      onClick: () => router.push("/attendance"),
    },
    {
      label: "Add Biometric",
      sub: missedPunch.length > 0 ? `${missedPunch.length} missed punch` : "Manual fallback",
      icon: Fingerprint,
      tone: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
      onClick: () => router.push("/attendance?open=manual"),
    },
    {
      label: "Approvals",
      sub: totalPending > 0 ? `${totalPending} waiting` : "All caught up",
      icon: BadgeCheck,
      tone: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
      onClick: () =>
        router.push(
          pendingLeaves.length > 0
            ? "/leave?tab=approvals"
            : pendingCorr.length > 0
            ? "/attendance?tab=corrections"
            : "/leave?tab=approvals"
        ),
    },
    {
      label: "My Team",
      sub: `${team.length} active staff`,
      icon: Users,
      tone: "bg-indigo-500/10 text-indigo-600 dark:text-indigo-400",
      onClick: () => router.push("/employees"),
    },
  ];

  return (
    <div className="space-y-4 sm:space-y-5">
      <MonthlyConfirmBanner todayIso={realTodayIso} scopedEmployeeIds={teamIds} targetEmployeeId={managerUid} />

      {/* Mobile-First Manager Hero Card */}
      <div className="relative overflow-hidden rounded-2xl border border-primary/15 bg-gradient-to-br from-primary/10 via-card to-amber-500/5 p-4 shadow-sm sm:p-5">
        <div className="flex flex-col gap-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3.5">
            <EmployeeAvatar id={managerUid || "MGR"} name={managerName} size={50} />
            <div className="min-w-0">
              <p className="text-[11px] font-medium uppercase tracking-wider text-primary">
                {fmtDate(realTodayIso)} · Manager Workspace
              </p>
              <h1 className="truncate text-xl font-bold tracking-tight text-foreground sm:text-2xl">
                {greeting}, {firstName}
              </h1>
              <p className="mt-0.5 truncate text-xs text-muted-foreground">
                {managerEmp?.designation || "Team Manager"} · Managing {team.length} member{team.length === 1 ? "" : "s"}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <Badge variant="outline" className="bg-background/70 text-[10px] font-medium">
                  My Punch: {myTodayRec?.checkIn ? `In ${myTodayRec.checkIn}` : "Not scanned"}
                </Badge>
                {managerEmp?.branch && (
                  <Badge variant="outline" className="bg-background/70 text-[10px] font-medium">
                    {managerEmp.branch}
                  </Badge>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-center">
            {unreadNotifs > 0 && (
              <Button
                size="sm"
                variant="outline"
                className="h-8 gap-1.5 rounded-xl bg-background/80 text-xs font-medium"
                onClick={() => router.push("/notifications")}
              >
                <Bell className="h-3.5 w-3.5 text-primary" />
                {unreadNotifs} alert{unreadNotifs > 1 ? "s" : ""}
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              className="h-8 gap-1 rounded-xl bg-background/80 text-xs font-medium"
              onClick={() => router.push(managerUid ? `/employees/${managerUid}` : "/employees")}
            >
              My Profile <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </div>

      {/* Tactile Quick Actions (2x2 on Mobile) */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
        {quickActions.map((act) => {
          const Icon = act.icon;
          return (
            <button
              key={act.label}
              onClick={act.onClick}
              className="group flex items-center gap-3 rounded-2xl border border-border bg-card p-3 text-left shadow-xs transition-all hover:border-primary/30 hover:shadow-sm active:scale-[0.98]"
            >
              <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${act.tone}`}>
                <Icon className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-foreground sm:text-[13px]">{act.label}</p>
                <p className="truncate text-[11px] text-muted-foreground">{act.sub}</p>
              </div>
            </button>
          );
        })}
      </div>

      {/* 2x2 Mobile KPI Grid */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3 xl:grid-cols-4">
        <KpiCard
          label="Team Present"
          value={`${present}/${team.length}`}
          hint={`${late} late · ${halfDay} half-day`}
          icon={<UserCheck className="h-4 w-4 text-emerald-600" />}
          onClick={() => router.push("/attendance")}
        />
        <KpiCard
          label="Pending Approvals"
          value={String(totalPending)}
          hint={`${pendingLeaves.length} leave · ${pendingCompOffs.length} comp-off · ${pendingCorr.length + pendingAttConfirm.length} att.`}
          icon={<BadgeCheck className="h-4 w-4 text-amber-600" />}
          onClick={() => router.push(pendingCompOffs.length > 0 && pendingLeaves.length === 0 ? "/leave?tab=compoff" : "/leave?tab=approvals")}
        />
        <KpiCard
          label="Leave / Absent"
          value={String(onLeave + absent)}
          hint={`${onLeave} leave · ${absent} absent`}
          icon={<CalendarDays className="h-4 w-4 text-blue-500" />}
          onClick={() => router.push("/leave")}
        />
        <KpiCard
          label="Missed / No Scan"
          value={String(missedPunch.length + notScanned)}
          hint={`${missedPunch.length} missed · ${notScanned} no scan`}
          icon={<AlertTriangle className="h-4 w-4 text-rose-500" />}
          onClick={() => router.push("/attendance")}
        />
      </div>

      {/* Actionable Queue + Live Team Today Roster */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {/* Pending Manager Approvals */}
        <Card className="overflow-hidden rounded-2xl border-border shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 border-b border-border/70 bg-muted/20 px-4 py-3">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <BadgeCheck className="h-4 w-4 text-primary" /> Needs Your Approval
            </CardTitle>
            {totalPending > 0 && (
              <Badge variant="outline" className="border-amber-500/40 bg-amber-500/10 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                {totalPending} pending
              </Badge>
            )}
          </CardHeader>
          <CardContent className="max-h-[290px] divide-y divide-border/60 overflow-y-auto p-2 scrollbar-thin">
            {totalPending === 0 ? (
              <div className="flex flex-col items-center justify-center py-8 text-center">
                <CheckCircle2 className="mb-1.5 h-8 w-8 text-emerald-500/80" />
                <p className="text-xs font-semibold text-foreground">All Approvals Caught Up</p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">No team leave or correction requests waiting.</p>
              </div>
            ) : (
              <>
                {pendingLeaves.slice(0, 5).map((l) => (
                  <button
                    key={l.id}
                    onClick={() => router.push("/leave?tab=approvals")}
                    className="flex w-full items-center justify-between gap-2.5 rounded-xl px-2.5 py-2 text-left hover:bg-muted/50 transition-colors"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <EmployeeAvatar id={l.employeeId} name={nameOf(data, l.employeeId)} size={30} />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-foreground">{nameOf(data, l.employeeId)}</p>
                        <p className="truncate text-[11px] text-muted-foreground">
                          {l.type} · {fmtDate(l.startDate)} ({l.days}d)
                        </p>
                      </div>
                    </div>
                    <StatusBadge status={l.status} />
                  </button>
                ))}
                {pendingCorr.slice(0, 5).map((c) => (
                  <button
                    key={c.id}
                    onClick={() => router.push("/attendance?tab=corrections")}
                    className="flex w-full items-center justify-between gap-2.5 rounded-xl px-2.5 py-2 text-left hover:bg-muted/50 transition-colors"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <EmployeeAvatar id={c.employeeId} name={nameOf(data, c.employeeId)} size={30} />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-foreground">{nameOf(data, c.employeeId)}</p>
                        <p className="truncate text-[11px] text-muted-foreground">
                          Correction · {fmtDate(c.date)} ({c.requestedIn}–{c.requestedOut})
                        </p>
                      </div>
                    </div>
                    <StatusBadge status={c.status} />
                  </button>
                ))}
                {pendingAttConfirm.slice(0, 4).map((a) => (
                  <button
                    key={a.id}
                    onClick={() => router.push("/attendance?tab=confirmation")}
                    className="flex w-full items-center justify-between gap-2.5 rounded-xl px-2.5 py-2 text-left hover:bg-muted/50 transition-colors"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <EmployeeAvatar id={a.employeeId} name={nameOf(data, a.employeeId)} size={30} />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-foreground">{nameOf(data, a.employeeId)}</p>
                        <p className="truncate text-[11px] text-muted-foreground">
                          Punch confirm · {fmtDate(a.date)} ({a.checkIn || "Missing"} – {a.checkOut || "—"})
                        </p>
                      </div>
                    </div>
                    <StatusBadge status={a.confirmation} />
                  </button>
                ))}
              </>
            )}
          </CardContent>
        </Card>

        {/* Live Team Today Attendance Roster */}
        <Card className="overflow-hidden rounded-2xl border-border shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 border-b border-border/70 bg-muted/20 px-4 py-3">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <Users className="h-4 w-4 text-primary" /> Team Status Today
            </CardTitle>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 gap-1 px-2 text-xs text-primary hover:text-primary"
              onClick={() => router.push("/attendance")}
            >
              Register <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </CardHeader>
          <CardContent className="max-h-[290px] divide-y divide-border/60 overflow-y-auto p-2 scrollbar-thin">
            {teamRosterToday.length === 0 ? (
              <p className="px-3 py-8 text-center text-xs text-muted-foreground">
                No direct team members assigned yet.
              </p>
            ) : (
              teamRosterToday.map(({ member, rec }) => {
                const isMissed = Boolean(rec?.exception) || Boolean(rec && !rec.checkIn && rec.checkOut);
                return (
                  <button
                    key={member.id}
                    onClick={() => router.push(`/employees/${member.id}`)}
                    className="flex w-full items-center justify-between gap-2.5 rounded-xl px-2.5 py-2 text-left hover:bg-muted/50 transition-colors"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <EmployeeAvatar id={member.id} name={member.name} size={30} />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-foreground">{member.name}</p>
                        <p className="truncate text-[11px] text-muted-foreground">
                          {rec ? (
                            <>
                              In: {rec.checkIn || (isMissed ? "Missing" : "—")} · Out: {rec.checkOut || "—"}
                            </>
                          ) : (
                            `${member.designation} · No punch yet`
                          )}
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {rec?.exception && (
                        <span className="hidden sm:inline-flex rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                          {rec.exception}
                        </span>
                      )}
                      {rec ? (
                        <StatusBadge status={rec.status} />
                      ) : (
                        <span className="rounded-full border border-border bg-muted/50 px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                          Pending
                        </span>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </CardContent>
        </Card>
      </div>

      {/* Dedicated Comp-Off Credits & Approvals Section (Manager Portal) */}
      <CompOffApprovalsCard scopedIds={teamIds} maxItems={6} title="Team Comp-Offs & Approvals" />

      {/* Attendance Strength Trend + Upcoming Team Leaves & Announcements */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <ChartCard title="Team attendance strength" subtitle="Last 14 working days (% present)">
          {mounted ? (
            trend.length === 0 ? (
              <div className="flex h-[200px] items-center justify-center text-xs text-muted-foreground">
                No recent attendance data for team yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height={200}>
                <AreaChart data={trend} margin={{ left: -20, right: 10 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
                  <XAxis dataKey="date" tick={{ fontSize: 10 }} stroke="hsl(var(--muted-foreground))" />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 10 }} stroke="hsl(var(--muted-foreground))" />
                  <Tooltip contentStyle={{ fontSize: 12, borderRadius: 8 }} />
                  <Area
                    type="monotone"
                    dataKey="strength"
                    stroke="#356AE6"
                    fill="#356AE6"
                    fillOpacity={0.12}
                    strokeWidth={2}
                  />
                </AreaChart>
              </ResponsiveContainer>
            )
          ) : (
            <div className="h-[200px] w-full animate-pulse rounded bg-muted/40" />
          )}
        </ChartCard>

        <Card className="overflow-hidden rounded-2xl border-border shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 border-b border-border/70 bg-muted/20 px-4 py-3">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <CalendarDays className="h-4 w-4 text-primary" /> Upcoming Team Leave
            </CardTitle>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 gap-1 px-2 text-xs text-primary hover:text-primary"
              onClick={() => router.push("/leave")}
            >
              All <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </CardHeader>
          <CardContent className="max-h-[220px] space-y-1.5 overflow-y-auto p-3 scrollbar-thin">
            {upcomingLeaves.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted-foreground">No upcoming team leave requests.</p>
            ) : (
              upcomingLeaves.map((l) => (
                <div key={l.id} className="flex items-center justify-between gap-2 rounded-xl border border-border/60 bg-background/60 px-2.5 py-2">
                  <span className="flex min-w-0 items-center gap-2">
                    <EmployeeAvatar id={l.employeeId} name={nameOf(data, l.employeeId)} size={26} />
                    <span className="min-w-0">
                      <span className="block truncate text-xs font-medium text-foreground">{nameOf(data, l.employeeId)}</span>
                      <span className="block text-[10px] text-muted-foreground">
                        {fmtDate(l.startDate)} · {l.days}d {l.type}
                      </span>
                    </span>
                  </span>
                  <StatusBadge status={l.status} />
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card className="overflow-hidden rounded-2xl border-border shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 border-b border-border/70 bg-muted/20 px-4 py-3">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <Megaphone className="h-4 w-4 text-primary" /> Announcements
            </CardTitle>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 gap-1 px-2 text-xs text-primary hover:text-primary"
              onClick={() => router.push("/notifications")}
            >
              All <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </CardHeader>
          <CardContent className="max-h-[220px] space-y-2 overflow-y-auto p-3 scrollbar-thin">
            {visibleAnnouncements.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted-foreground">No announcements published.</p>
            ) : (
              visibleAnnouncements.map((a) => (
                <div key={a.id} className="rounded-xl border border-border/80 bg-background/70 p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-xs font-semibold text-foreground">{a.title}</p>
                    {a.priority === "High" && (
                      <span className="shrink-0 rounded-full bg-rose-500/10 px-2 py-0.5 text-[9px] font-bold text-rose-600 dark:text-rose-400">
                        Urgent
                      </span>
                    )}
                  </div>
                  <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-muted-foreground">{a.message}</p>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* All Employee Birthdays */}
      <AllEmployeeBirthdaysCard employees={data.employees} todayIso={realTodayIso} layout="grid" />
    </div>
  );
}

/* ---------- Employee dashboard ---------- */

function EmployeeDashboard({ me }: { me: any }) {
  const { data, session, pendingDocumentsCount } = useStore();
  const router = useRouter();
  const [showPay, setShowPay] = useState(true);
  const [compOffModalOpen, setCompOffModalOpen] = useState(false);
  const [resignModalOpen, setResignModalOpen] = useState(false);
  const myResignation = useMemo(
    () => (data.resignations || []).find((r) => r.employeeId === me.id && r.status !== "Rejected" && r.status !== "Withdrawn"),
    [data.resignations, me.id]
  );

  const realTodayIso = useMemo(() => {
    try {
      return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    } catch {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    }
  }, []);

  const greeting = useMemo(() => {
    const h = new Date().getHours();
    if (h < 12) return "Good morning";
    if (h < 17) return "Good afternoon";
    return "Good evening";
  }, []);

  const mine = useMemo(
    () => data.attendance.filter((a) => a.employeeId === me.id),
    [data.attendance, me.id]
  );

  const todayRec = useMemo(
    () => mine.find((a) => a.date === realTodayIso),
    [mine, realTodayIso]
  );

  const lastRec = useMemo(
    () =>
      [...mine]
        .filter((a) => a.date < realTodayIso && (a.checkIn || a.checkOut))
        .sort((a, b) => b.date.localeCompare(a.date))[0],
    [mine, realTodayIso]
  );

  const activePeriod = realTodayIso.slice(0, 7);

  const activeMonthLabel = useMemo(() => {
    try {
      return new Date(activePeriod + "-01T00:00:00Z").toLocaleDateString("en-IN", {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      });
    } catch {
      return activePeriod;
    }
  }, [activePeriod]);

  const month = useMemo(
    () => mine.filter((a) => a.date.startsWith(activePeriod)),
    [mine, activePeriod]
  );

  const counts = {
    present: month.filter((a) => ["Present", "Late"].includes(a.status)).length,
    absent: month.filter((a) => a.status === "Absent").length,
    leave: month.filter((a) => a.status === "Leave").length,
    late: month.filter((a) => a.status === "Late").length,
  };
  const workingDays = month.filter((a) => !["Week Off", "Holiday"].includes(a.status)).length;
  const attendanceRate = workingDays > 0 ? Math.round((counts.present / workingDays) * 100) : 0;

  const policySummary = useMemo(
    () =>
      evaluateMonthlyAttendancePolicy(
        me.id,
        activePeriod,
        data.attendance,
        data.leaves,
        me,
        data.holidays
      ),
    [me, activePeriod, data.attendance, data.leaves, data.holidays]
  );

  const todayLoginClass = useMemo(
    () => (todayRec?.checkIn ? classifyLoginTime(todayRec.checkIn, Math.max(0, policySummary.graceUsed - 1)) : null),
    [todayRec?.checkIn, policySummary.graceUsed]
  );

  const balances = data.leaveBalances[me.id] ?? {};
  const leaveSummary = useMemo(
    () => computeEmployeeLeaveSummary(me.id, data.leaves, me.joiningDate, balances, realTodayIso),
    [me.id, data.leaves, me.joiningDate, balances, realTodayIso]
  );

  const myLeaves = data.leaves.filter((l) => l.employeeId === me.id).slice(0, 4);
  const myCompOffRequests = (data.compOffRequests || []).filter((r) => r.employeeId === me.id);
  const pendingCompOffCount = myCompOffRequests.filter((r) => r.status === "Pending").length;
  const weekOffPolicy = useMemo(() => getEmployeeWeekOffPolicy(me), [me]);
  const confirmPending = mine.filter((a) => a.confirmation === "Awaiting Employee");
  const latestRun = data.payrollRuns
    .filter((r) => r.status === "Payment Recorded")
    .sort((a, b) => b.period.localeCompare(a.period))[0];
  const slip = latestRun ? payslipFor(me, data.salaryStructures, policySummary.cappedLopDays) : null;
  const myAssets = data.assets.filter((a) => a.assignedTo === me.id);
  const myDocs = data.documents.filter((d) => d.ownerId === me.id && d.status === "Verified");
  const myPendingDocs = data.documents.filter((d) => d.ownerId === me.id && d.status === "Pending Verification");
  const myPendingDocCount = Math.max(pendingDocumentsCount, myPendingDocs.length);
  const unreadNotifs = data.notifications.filter((n) => !n.read);

  const userShift =
    data.shifts.find((s) => s.id === todayRec?.shiftId) ||
    data.shifts.find((s) => s.id === "SH-GEN") ||
    data.shifts[0];

  const workedLabel = useMemo(() => {
    if (!todayRec) return null;
    const totalMins = computeWorkedMinutes(
      todayRec.checkIn,
      todayRec.checkOut,
      todayRec.workedMinutes ? todayRec.workedMinutes / 60 : 0,
      { date: todayRec.date, includeLiveElapsed: true }
    );
    if (!totalMins) return null;
    const hrs = Math.floor(totalMins / 60);
    const mins = totalMins % 60;
    return `${hrs}h ${mins}m`;
  }, [todayRec]);

  const visibleAnnouncements = useMemo(() => {
    const myBranch = me?.branch || session?.branch;
    const myDept = me?.department;

    return data.announcements.filter((ann) => {
      const aud = (ann.audience || "All Employees").toLowerCase().trim();
      if (aud === "all employees" || aud === "all" || !aud) return true;
      if (aud === "managers only") return false;
      if (aud.includes("branch")) {
        const scope = (ann.scope || "").toLowerCase().trim();
        return !scope || (myBranch || "").toLowerCase().includes(scope) || scope.includes((myBranch || "").toLowerCase());
      }
      if (aud.includes("dept") || aud.includes("department")) {
        const scope = (ann.scope || "").toLowerCase().trim();
        return !scope || (myDept || "").toLowerCase().includes(scope) || scope.includes((myDept || "").toLowerCase());
      }
      return true;
    });
  }, [data.announcements, me, session]);

  const upcomingHolidays = useMemo(() => {
    const myBranch = (me?.branch || session?.branch || "").toLowerCase();
    return data.holidays
      .filter((h) => {
        if (h.date < realTodayIso) return false;
        if (!Array.isArray(h.branches) || h.branches.length === 0) return true;
        return h.branches.some(
          (b: string) => b.toLowerCase().includes("all") || b.toLowerCase() === myBranch
        );
      })
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(0, 3);
  }, [data.holidays, me?.branch, session?.branch, realTodayIso]);

  const quickActions = [
    {
      label: "Apply Leave",
      sub: "Request time off",
      icon: Plane,
      tone: "bg-blue-500/10 text-blue-600 dark:text-blue-400",
      onClick: () => router.push("/leave?open=apply"),
    },
    {
      label: "Request Comp-Off",
      sub:
        pendingCompOffCount > 0
          ? `${leaveSummary.compOffEarned} earned · ${pendingCompOffCount} pending`
          : `${leaveSummary.compOffEarned} earned · ${leaveSummary.compOffRemaining} avail`,
      icon: Award,
      tone: "bg-purple-500/10 text-purple-600 dark:text-purple-400",
      onClick: () => setCompOffModalOpen(true),
    },
    ...(weekOffPolicy.mode === "flexible"
      ? [
          {
            label: "Apply Week Off",
            sub: "Auto-approved choice",
            icon: Sparkles,
            tone: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
            onClick: () => router.push("/leave?open=weekoff"),
          },
        ]
      : [
          {
            label: "Attendance",
            sub: "Biometric logs",
            icon: Fingerprint,
            tone: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
            onClick: () => router.push("/attendance"),
          },
        ]),
    {
      label: "My Payslip",
      sub: "Salary & slips",
      icon: Wallet,
      tone: "bg-indigo-500/10 text-indigo-600 dark:text-indigo-400",
      onClick: () => router.push("/payroll?tab=payslips"),
    },
    {
      label: "Documents",
      sub: myPendingDocCount > 0 ? `${myPendingDocCount} pending HR` : `${myDocs.length} verified`,
      icon: FileText,
      tone: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
      onClick: () => router.push(myPendingDocCount > 0 ? "/documents?tab=pending" : "/documents"),
    },
    ...(myResignation
      ? []
      : [
          {
            label: "Resignation",
            sub: "Submit exit request",
            icon: LogOut,
            tone: "bg-rose-500/10 text-rose-600 dark:text-rose-400",
            onClick: () => setResignModalOpen(true),
          },
        ]),
  ];

  return (
    <div className="space-y-4 sm:space-y-5">
      <MonthlyConfirmBanner todayIso={realTodayIso} targetEmployeeId={me.id} />

      {myResignation && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/5 px-4 py-3 text-xs">
          <div className="flex items-center gap-2.5">
            <LogOut className="h-4 w-4 text-rose-600 shrink-0" />
            <div>
              <p className="font-semibold text-foreground">
                Resignation Request Submitted · HR Status: {myResignation.hrApproval}
              </p>
              <p className="text-muted-foreground">
                Resigned {fmtDate(myResignation.resignationDate)} · Last Working Day {fmtDate(myResignation.lastWorkingDay)}
              </p>
            </div>
          </div>
          <StatusBadge status={myResignation.hrApproval === "Pending" ? "Pending Approval" : myResignation.status} />
        </div>
      )}

      {/* Native Mobile-First Hero Welcome Card */}
      <div className="relative overflow-hidden rounded-2xl border border-primary/15 bg-gradient-to-br from-primary/10 via-card to-indigo-500/5 p-4 shadow-sm sm:p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3.5">
            <EmployeeAvatar id={me.id} name={me.name} size={52} />
            <div className="min-w-0">
              <p className="text-[11px] font-medium uppercase tracking-wider text-primary">
                {fmtDate(realTodayIso)}
              </p>
              <h1 className="truncate text-xl font-bold tracking-tight text-foreground sm:text-2xl">
                {greeting}, {(me?.name || session?.name || "Employee").split(" ")[0]}
              </h1>
              <p className="mt-0.5 truncate text-xs text-muted-foreground">
                {me.designation} · {me.department}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <Badge variant="outline" className="bg-background/70 text-[10px] font-medium">
                  {me.id}
                </Badge>
                <Badge variant="outline" className="bg-background/70 text-[10px] font-medium">
                  {me.branch}
                </Badge>
                {userShift && (
                  <Badge variant="outline" className="bg-background/70 text-[10px] font-medium">
                    {userShift.start} – {userShift.end}
                  </Badge>
                )}
                <Badge
                  variant="outline"
                  className={
                    weekOffPolicy.mode === "flexible"
                      ? "border-emerald-500/30 bg-emerald-500/10 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300"
                      : "bg-background/70 text-[10px] font-medium"
                  }
                >
                  {weekOffPolicy.mode === "flexible" ? "Flexible Week Off (Auto-Approved)" : `${weekOffPolicy.defaultDay || "Sunday"} Paid Week Off`}
                </Badge>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-center">
            {unreadNotifs.length > 0 && (
              <Button
                size="sm"
                variant="outline"
                className="h-8 gap-1.5 rounded-xl bg-background/80 text-xs font-medium"
                onClick={() => router.push("/notifications")}
              >
                <Bell className="h-3.5 w-3.5 text-primary" />
                {unreadNotifs.length} alert{unreadNotifs.length > 1 ? "s" : ""}
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              className="h-8 gap-1 rounded-xl bg-background/80 text-xs font-medium"
              onClick={() => router.push(`/employees/${me.id}`)}
            >
              My Profile <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      </div>

      {/* Tactile Self-Service Quick Actions */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5 sm:gap-3">
        {quickActions.map((act) => {
          const Icon = act.icon;
          return (
            <button
              key={act.label}
              onClick={act.onClick}
              className="group flex items-center gap-3 rounded-2xl border border-border bg-card p-3 text-left shadow-xs transition-all hover:border-primary/30 hover:shadow-sm active:scale-[0.98]"
            >
              <div className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${act.tone}`}>
                <Icon className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-foreground sm:text-[13px]">{act.label}</p>
                <p className="truncate text-[11px] text-muted-foreground">{act.sub}</p>
              </div>
            </button>
          );
        })}
      </div>

      {/* Employee Summary KPI Cards */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 sm:gap-3">
        <KpiCard
          label="Attendance Rate"
          value={`${attendanceRate}%`}
          hint={`${counts.present}/${workingDays || 0} working days`}
          icon={<CalendarCheck2 className="h-4 w-4 text-emerald-600" />}
          onClick={() => router.push("/attendance")}
        />
        <KpiCard
          label="Leaves Remaining"
          value={`${leaveSummary.totalRemaining} Days`}
          hint={`${leaveSummary.availableThisMonth}/1 available this month`}
          icon={<Plane className="h-4 w-4 text-blue-600" />}
          onClick={() => router.push("/leave")}
        />
        <KpiCard
          label="Comp-Offs Earned"
          value={`${leaveSummary.compOffEarned} ${leaveSummary.compOffEarned === 1 ? "Day" : "Days"}`}
          hint={`${leaveSummary.compOffRemaining} available · ${leaveSummary.compOffUsed} used`}
          icon={<Award className="h-4 w-4 text-purple-600" />}
          onClick={() => router.push("/leave?tab=compoff")}
        />
        <KpiCard
          label="Week Off Policy"
          value={weekOffPolicy.mode === "flexible" ? "Employee Choice" : weekOffPolicy.defaultDay || "Sunday"}
          hint={weekOffPolicy.mode === "flexible" ? "Auto-approved · Tap to apply" : "Default paid weekly off"}
          icon={<Sparkles className="h-4 w-4 text-amber-600" />}
          onClick={() =>
            router.push(weekOffPolicy.mode === "flexible" ? "/leave?open=weekoff" : "/leave")
          }
        />
      </div>

      {/* Primary Row: Biometric Attendance Today + Monthly Summary */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="overflow-hidden rounded-2xl border-border shadow-sm lg:col-span-1">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 border-b border-border/70 bg-muted/20 px-4 py-3">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <Fingerprint className="h-4 w-4 text-primary" /> Today&apos;s Attendance
            </CardTitle>
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
              <ShieldCheck className="h-3 w-3" /> Biometric
            </span>
          </CardHeader>
          <CardContent className="p-4 space-y-3.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-[11px] font-medium text-muted-foreground">Status</p>
                <p className="mt-0.5 text-xl font-bold tracking-tight text-foreground">
                  {todayRec?.status ?? "Awaiting Punch"}
                </p>
                {todayLoginClass && todayRec?.checkIn ? (
                  <p
                    className={`mt-0.5 text-[11px] font-medium ${
                      todayLoginClass.tier === "half_day"
                        ? "text-rose-600 dark:text-rose-400"
                        : todayLoginClass.tier === "late"
                        ? "text-amber-600 dark:text-amber-400"
                        : "text-emerald-600 dark:text-emerald-400"
                    }`}
                  >
                    {todayLoginClass.label}
                  </p>
                ) : (
                  <p className="mt-0.5 text-[11px] text-muted-foreground">
                    10:00 AM – 6:30 PM · Not late until 10:10 AM
                  </p>
                )}
              </div>
              {todayRec && <StatusBadge status={todayRec.confirmation} />}
            </div>

            {userShift && (
              <div className="flex items-center justify-between rounded-xl border border-primary/15 bg-primary/5 px-3 py-2 text-xs">
                <span className="flex items-center gap-1.5 font-medium text-foreground">
                  <Clock className="h-3.5 w-3.5 text-primary" /> {userShift.name}
                </span>
                <span className="font-semibold text-primary">
                  {userShift.start} – {userShift.end}
                </span>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-xl border border-border/70 bg-muted/40 px-3 py-2.5">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Biometric In</p>
                <p className="mt-0.5 text-base font-bold tabular-nums text-foreground">
                  {todayRec?.checkIn ?? "—"}
                </p>
              </div>
              <div className="rounded-xl border border-border/70 bg-muted/40 px-3 py-2.5">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Biometric Out</p>
                <p className="mt-0.5 text-base font-bold tabular-nums text-foreground">
                  {todayRec?.checkOut ?? "—"}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between text-[11px] text-muted-foreground pt-0.5">
              <span>{todayRec?.deviceUsed || "Office Biometric Terminal"}</span>
              {workedLabel ? (
                <span className="font-semibold text-foreground">Worked: {workedLabel}</span>
              ) : !todayRec && lastRec ? (
                <span>
                  Last log: {fmtDate(lastRec.date)}
                </span>
              ) : null}
            </div>

            {confirmPending.length > 0 && (
              <Button
                size="sm"
                className="w-full rounded-xl text-xs font-semibold"
                onClick={() => router.push("/attendance?tab=confirmation")}
              >
                Confirm Biometric Attendance ({confirmPending.length} pending)
              </Button>
            )}
          </CardContent>
        </Card>

        <Card className="overflow-hidden rounded-2xl border-border shadow-sm lg:col-span-2">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 border-b border-border/70 bg-muted/20 px-4 py-3">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <CalendarCheck2 className="h-4 w-4 text-primary" /> {activeMonthLabel} Summary
            </CardTitle>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 gap-1 px-2 text-xs text-primary hover:text-primary"
              onClick={() => router.push("/attendance")}
            >
              View Log <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </CardHeader>
          <CardContent className="p-4 space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                { label: "Present", value: counts.present, tone: "text-emerald-600 dark:text-emerald-400", bg: "bg-emerald-500/8 border-emerald-500/20" },
                { label: "Late Arrivals", value: counts.late, tone: "text-amber-600 dark:text-amber-400", bg: "bg-amber-500/8 border-amber-500/20" },
                { label: "On Leave", value: counts.leave, tone: "text-sky-600 dark:text-sky-400", bg: "bg-sky-500/8 border-sky-500/20" },
                { label: "Absent", value: counts.absent, tone: "text-rose-600 dark:text-rose-400", bg: "bg-rose-500/8 border-rose-500/20" },
              ].map((s) => (
                <div key={s.label} className={`rounded-xl border px-3 py-3.5 text-center ${s.bg}`}>
                  <p className={`text-2xl font-bold tabular-nums ${s.tone}`}>{s.value}</p>
                  <p className="mt-0.5 text-[11px] font-medium text-muted-foreground">{s.label}</p>
                </div>
              ))}
            </div>

            <div className="rounded-xl border border-border/70 bg-muted/25 p-3">
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <span className="font-medium text-muted-foreground">Monthly Attendance Rate</span>
                <span className="font-bold text-foreground">
                  {attendanceRate}% ({counts.present}/{workingDays || 0} working days)
                </span>
              </div>
              <Progress value={attendanceRate} className="h-2" />
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 text-[11px]">
              <div className="rounded-xl border border-border/60 bg-background/60 px-2.5 py-2">
                <span className="text-muted-foreground block">On-Time Cutoff</span>
                <span className="font-bold text-foreground">
                  10:10 AM
                </span>
              </div>
              <div className="rounded-xl border border-border/60 bg-background/60 px-2.5 py-2">
                <span className="text-muted-foreground block">Late (to 12 PM)</span>
                <span className="font-bold text-amber-600 dark:text-amber-400">
                  {policySummary.lateLogins} this month
                </span>
              </div>
              <div className="rounded-xl border border-border/60 bg-background/60 px-2.5 py-2">
                <span className="text-muted-foreground block">After 12 PM Cut</span>
                <span className="font-bold text-rose-600 dark:text-rose-400">
                  {policySummary.halfDayAfterNoonCount} half-day
                </span>
              </div>
              <div className="rounded-xl border border-border/60 bg-background/60 px-2.5 py-2">
                <span className="text-muted-foreground block">Est. Policy LOP</span>
                <span
                  className={`font-bold ${
                    policySummary.cappedLopDays > 0
                      ? "text-rose-600 dark:text-rose-400"
                      : "text-emerald-600 dark:text-emerald-400"
                  }`}
                >
                  {policySummary.cappedLopDays}d {policySummary.isLopCapped ? "(15d cap)" : ""}
                </span>
              </div>
            </div>

            {policySummary.abandonmentRisk && (
              <div className="rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-[11px] text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
                <strong>Policy Alert:</strong> {policySummary.consecutiveAbsentMax} consecutive unapproved absent days recorded. 5+ consecutive days without permission/overstay is treated as abandonment.
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Second Row: Leave Balances, Latest Payslip & Announcements */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="overflow-hidden rounded-2xl border-border shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 border-b border-border/70 bg-muted/20 px-4 py-3">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <Plane className="h-4 w-4 text-primary" /> Emergency Leave
            </CardTitle>
            <Badge variant="outline" className="text-[10px] font-semibold">
              {leaveSummary.totalRemaining} days left
            </Badge>
          </CardHeader>
          <CardContent className="p-4">
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-xl border border-border/80 bg-background/70 px-3 py-2.5">
                <p className="text-xl font-bold tabular-nums text-foreground">{leaveSummary.availableThisMonth}/1</p>
                <p className="truncate text-[11px] text-muted-foreground">This Month (1/mo)</p>
              </div>
              <div className="rounded-xl border border-border/80 bg-background/70 px-3 py-2.5">
                <p className="text-xl font-bold tabular-nums text-blue-600 dark:text-blue-400">{leaveSummary.leavesEarned}</p>
                <p className="truncate text-[11px] text-muted-foreground">Leaves Earned</p>
              </div>
              <div className="rounded-xl border border-border/80 bg-background/70 px-3 py-2.5">
                <p className="text-xl font-bold tabular-nums text-amber-600 dark:text-amber-400">{leaveSummary.leavesUsed}</p>
                <p className="truncate text-[11px] text-muted-foreground">Leaves Used</p>
              </div>
              <div className="rounded-xl border border-border/80 bg-background/70 px-3 py-2.5">
                <p className="text-xl font-bold tabular-nums text-purple-600 dark:text-purple-400">{leaveSummary.compOffEarned}</p>
                <p className="truncate text-[11px] text-muted-foreground">
                  Comp-Offs Earned ({leaveSummary.compOffRemaining} left)
                </p>
              </div>
            </div>
            <div className="mt-3.5 grid grid-cols-2 gap-2">
              <Button
                size="sm"
                className="rounded-xl text-xs font-semibold"
                onClick={() => router.push("/leave?open=apply")}
              >
                Apply Leave
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="gap-1 rounded-xl border-purple-500/30 bg-purple-500/5 text-xs font-semibold text-purple-700 hover:bg-purple-500/10 dark:text-purple-300"
                onClick={() => setCompOffModalOpen(true)}
              >
                <Award className="h-3.5 w-3.5" /> Request Comp-Off
              </Button>
            </div>
            {weekOffPolicy.mode === "flexible" && (
              <Button
                size="sm"
                variant="outline"
                className="mt-2 w-full gap-1.5 rounded-xl border-emerald-500/30 bg-emerald-500/5 text-xs font-semibold text-emerald-700 hover:bg-emerald-500/10 dark:text-emerald-300"
                onClick={() => router.push("/leave?open=weekoff")}
              >
                <Sparkles className="h-3.5 w-3.5" /> Apply Week Off (Auto-Approved)
              </Button>
            )}
            <p className="mt-2 text-[10px] leading-relaxed text-muted-foreground text-center">
              Starts at 0 · +1 leave allocated after monthly attendance confirmation
            </p>
          </CardContent>
        </Card>

        <Card className="overflow-hidden rounded-2xl border-border shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 border-b border-border/70 bg-muted/20 px-4 py-3">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <Wallet className="h-4 w-4 text-primary" /> Latest Payslip
            </CardTitle>
            {slip && (
              <button
                onClick={() => setShowPay((p) => !p)}
                className="rounded-lg p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                aria-label={showPay ? "Hide salary amount" : "Show salary amount"}
                title={showPay ? "Hide amount" : "Show amount"}
              >
                {showPay ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            )}
          </CardHeader>
          <CardContent className="p-4">
            {slip && latestRun ? (
              <>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-muted-foreground">{latestRun.period}</span>
                  <StatusBadge status={latestRun.status} />
                </div>
                <p className="mt-2 text-2xl font-bold tracking-tight text-foreground tabular-nums">
                  {showPay ? inr(slip.net) : "₹ ••••••"}
                </p>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  Net Pay · Gross {showPay ? inr(slip.gross) : "₹ ••••••"}
                </p>
                <Button
                  size="sm"
                  variant="outline"
                  className="mt-4 w-full rounded-xl text-xs font-semibold"
                  onClick={() => router.push("/payroll?tab=payslips")}
                >
                  View &amp; Download Payslip
                </Button>
              </>
            ) : (
              <EmptyState title="No payslip yet" />
            )}
          </CardContent>
        </Card>

        <Card className="overflow-hidden rounded-2xl border-border shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 border-b border-border/70 bg-muted/20 px-4 py-3">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <Megaphone className="h-4 w-4 text-primary" /> Announcements
            </CardTitle>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 gap-1 px-2 text-xs text-primary hover:text-primary"
              onClick={() => router.push("/notifications")}
            >
              All <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </CardHeader>
          <CardContent className="max-h-[210px] space-y-2 overflow-y-auto p-3 scrollbar-thin">
            {visibleAnnouncements.length === 0 ? (
              <p className="py-6 text-center text-xs text-muted-foreground">No announcements published.</p>
            ) : (
              visibleAnnouncements.slice(0, 4).map((a) => (
                <div key={a.id} className="rounded-xl border border-border/80 bg-background/70 p-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-xs font-semibold text-foreground">{a.title}</p>
                    {a.priority === "High" && (
                      <span className="shrink-0 rounded-full bg-rose-500/10 px-2 py-0.5 text-[9px] font-bold text-rose-600 dark:text-rose-400">
                        Urgent
                      </span>
                    )}
                  </div>
                  <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-muted-foreground">{a.message}</p>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* Third Row: My Leave Requests & Recent Alerts */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card className="overflow-hidden rounded-2xl border-border shadow-sm xl:col-span-2">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 border-b border-border/70 bg-muted/20 px-4 py-3">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <CalendarClock className="h-4 w-4 text-primary" /> My Leave Requests
            </CardTitle>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 gap-1 px-2 text-xs text-primary hover:text-primary"
              onClick={() => router.push("/leave")}
            >
              View All <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </CardHeader>
          <CardContent className="p-3 space-y-2">
            {myLeaves.length === 0 ? (
              <p className="py-5 text-center text-xs text-muted-foreground">No leave requests submitted yet.</p>
            ) : (
              myLeaves.map((l) => {
                const rejReason =
                  l.decisionNote ||
                  l.timeline?.slice().reverse().find((t: any) => t.stage === "Rejected" && t.note)?.note;
                return (
                  <div key={l.id} className="rounded-xl border border-border/70 bg-background/60 p-3 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-foreground">{l.type}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {fmtDate(l.startDate)} · {l.days} day{l.days > 1 ? "s" : ""}
                        </p>
                      </div>
                      <StatusBadge status={l.status} />
                    </div>
                    {l.status === "Rejected" && rejReason && (
                      <div className="rounded-lg border border-rose-200/80 bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
                        <span className="font-semibold">Note: </span>
                        <span className="italic">&ldquo;{rejReason}&rdquo;</span>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>

        <Card className="overflow-hidden rounded-2xl border-border shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 border-b border-border/70 bg-muted/20 px-4 py-3">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <Bell className="h-4 w-4 text-primary" /> Alerts
            </CardTitle>
            {unreadNotifs.length > 0 && (
              <Badge variant="outline" className="text-[10px] font-semibold">
                {unreadNotifs.length} unread
              </Badge>
            )}
          </CardHeader>
          <CardContent className="p-3 space-y-1.5">
            {unreadNotifs.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-5 text-center">
                <CheckCircle2 className="h-6 w-6 text-emerald-500 mb-1" />
                <p className="text-xs font-medium text-foreground">You&apos;re all caught up</p>
                <p className="text-[11px] text-muted-foreground">No unread alerts</p>
              </div>
            ) : (
              unreadNotifs.slice(0, 4).map((n) => (
                <button
                  key={n.id}
                  onClick={() => router.push("/notifications")}
                  className="block w-full rounded-xl border border-border/60 bg-background/60 px-3 py-2 text-left transition-colors hover:bg-muted/50"
                >
                  <p className="truncate text-xs font-semibold text-foreground">{n.title}</p>
                  <p className="truncate text-[10px] text-muted-foreground">{n.timestamp}</p>
                </button>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* Fourth Row: Documents, Assigned Assets & Upcoming Holidays */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        <Card className="overflow-hidden rounded-2xl border-border shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 border-b border-border/70 bg-muted/20 px-4 py-3">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <FileText className="h-4 w-4 text-primary" /> Documents
            </CardTitle>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 gap-1 px-2 text-xs text-primary hover:text-primary"
              onClick={() => router.push("/documents")}
            >
              Manage <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </CardHeader>
          <CardContent className="p-3 space-y-2">
            {myPendingDocCount > 0 && (
              <button
                type="button"
                onClick={() => router.push("/documents?tab=pending")}
                className="flex w-full items-center justify-between gap-2 rounded-xl bg-amber-500/10 px-3 py-2 text-left text-xs text-amber-800 transition-colors hover:bg-amber-500/15 dark:text-amber-300"
              >
                <span className="flex items-center gap-2">
                  <Clock className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    {myPendingDocCount} pending document{myPendingDocCount > 1 ? "s" : ""} awaiting HR/Super Admin approval.
                  </span>
                </span>
                <ChevronRight className="h-3.5 w-3.5 shrink-0" />
              </button>
            )}
            {myDocs.length === 0 ? (
              <div className="flex items-center gap-2 rounded-xl bg-muted/50 px-3 py-3 text-xs text-muted-foreground">
                <FileText className="h-4 w-4 shrink-0" />
                <span>No approved employee documents yet.</span>
              </div>
            ) : (
              <div className="space-y-1.5">
                {myDocs.slice(0, 4).map((d) => (
                  <div key={d.id} className="flex items-center justify-between gap-2 rounded-xl border border-border/60 px-2.5 py-2">
                    <span className="min-w-0 truncate text-xs font-medium">{d.name}</span>
                    <StatusBadge status={d.status} />
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="overflow-hidden rounded-2xl border-border shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 border-b border-border/70 bg-muted/20 px-4 py-3">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <Package className="h-4 w-4 text-primary" /> My Assets
            </CardTitle>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 gap-1 px-2 text-xs text-primary hover:text-primary"
              onClick={() => router.push("/assets")}
            >
              View <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </CardHeader>
          <CardContent className="p-3">
            {myAssets.length === 0 ? (
              <p className="py-4 text-center text-xs text-muted-foreground">No company assets assigned.</p>
            ) : (
              <div className="space-y-1.5">
                {myAssets.slice(0, 4).map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => router.push(a.status === "Pending Acceptance" ? "/assets?tab=pending" : "/assets")}
                    className="flex w-full items-center justify-between gap-2 rounded-xl border border-border/60 px-2.5 py-2 text-left transition-colors hover:bg-muted/30"
                  >
                    <span className="min-w-0 truncate text-xs font-medium text-foreground">{a.name}</span>
                    {a.status === "Pending Acceptance" ? (
                      <Badge className="shrink-0 bg-amber-500/15 text-[10px] text-amber-700 hover:bg-amber-500/20 dark:text-amber-300">
                        Approve Terms
                      </Badge>
                    ) : (
                      <Badge variant="outline" className="shrink-0 text-[10px]">{a.id}</Badge>
                    )}
                  </button>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="overflow-hidden rounded-2xl border-border shadow-sm">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 border-b border-border/70 bg-muted/20 px-4 py-3">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold">
              <CalendarDays className="h-4 w-4 text-primary" /> Upcoming Holidays
            </CardTitle>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 gap-1 px-2 text-xs text-primary hover:text-primary"
              onClick={() => router.push("/holidays")}
            >
              Calendar <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </CardHeader>
          <CardContent className="p-3 space-y-1.5">
            {upcomingHolidays.length === 0 ? (
              <p className="py-4 text-center text-xs text-muted-foreground">No upcoming holidays listed.</p>
            ) : (
              upcomingHolidays.map((h) => (
                <div key={h.id} className="flex items-center justify-between gap-2 rounded-xl border border-border/60 px-2.5 py-2">
                  <div className="min-w-0">
                    <span className="block truncate text-xs font-semibold text-foreground">{h.name}</span>
                    <span className="text-[10px] text-muted-foreground">{fmtDate(h.date)}</span>
                  </div>
                  <Badge variant="outline" className="shrink-0 text-[10px]">
                    {Array.isArray(h.branches) ? h.branches.join(", ") : h.branches}
                  </Badge>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* Employee Comp-Off Credit History */}
      <Card className="overflow-hidden rounded-2xl border-border shadow-sm">
        <CardHeader className="flex flex-row items-center justify-between space-y-0 border-b border-border/70 bg-muted/20 px-4 py-3">
          <div className="flex items-center gap-2">
            <Award className="h-4 w-4 text-purple-600 dark:text-purple-400" />
            <CardTitle className="text-sm font-semibold">My Comp-Off Requests</CardTitle>
            <Badge variant="outline" className="text-[10px] font-semibold border-purple-500/30 bg-purple-500/10 text-purple-700 dark:text-purple-300">
              {leaveSummary.compOffEarned} Earned · {leaveSummary.compOffRemaining} Avail
            </Badge>
          </div>
          <div className="flex items-center gap-1.5">
            <Button
              size="sm"
              variant="outline"
              className="h-7 gap-1 px-2.5 text-[11px] border-purple-500/30 text-purple-700 dark:text-purple-300"
              onClick={() => setCompOffModalOpen(true)}
            >
              <Plus className="h-3 w-3" /> Request Comp-Off
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-7 gap-1 px-2 text-xs text-primary hover:text-primary"
              onClick={() => router.push("/leave?tab=compoff")}
            >
              View All <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </CardHeader>
        <CardContent className="p-3">
          {myCompOffRequests.length === 0 ? (
            <p className="py-4 text-center text-xs text-muted-foreground">
              No Comp-Off requests submitted yet. Use &ldquo;Request Comp-Off&rdquo; when you work on a Sunday, Week Off, or Holiday.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {myCompOffRequests.slice(0, 3).map((co) => (
                <div key={co.id} className="rounded-xl border border-border/70 bg-background/60 p-3 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-foreground">
                      {fmtDate(co.workedDate)} · +{co.days}d
                    </span>
                    <StatusBadge status={co.status} />
                  </div>
                  <p className="truncate text-[11px] text-muted-foreground">
                    {co.dayType} · {co.reason}
                  </p>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <RequestCompOffDialog open={compOffModalOpen} onOpenChange={setCompOffModalOpen} />
      <SubmitResignationModal
        open={resignModalOpen}
        onOpenChange={setResignModalOpen}
        defaultEmployeeId={me.id}
        selfService
      />
    </div>
  );
}
