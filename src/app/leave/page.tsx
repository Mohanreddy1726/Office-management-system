"use client";

import { useEffect, useMemo, useState, useCallback } from "react";
import Link from "next/link";
import { useStore } from "@/lib/data/store";
import { GVK_POLICY, computeEmployeeLeaveSummary, getEmployeeWeekOffPolicy, validateLeavePolicyRequest } from "@/lib/policies";
import { RequestCompOffDialog } from "@/components/leave/RequestCompOffDialog";
import { CompOffApprovalsCard } from "@/components/leave/CompOffApprovalsCard";
import { PageHeader, KpiCard, StatusBadge, TabsShell, Field, Timeline, EmployeeAvatar } from "@/components/shared";
import { DataTable, exportCsv, type Column } from "@/components/data-table";
import { Person, Sel, useScope, useNames } from "@/components/form-bits";
import type { LeaveRequest, LeaveType, LeavePolicy, LeaveStage } from "@/lib/data/types";
import { fmtDate, initials, avatarColor } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { toast } from "sonner";
import { AppShell } from "@/components/shell";
import {
  CalendarDays, Download, Hourglass, Plus, CheckCircle2, Clock,
  Calendar, Check, X, Search, LayoutGrid, List, Building2, Shield,
  ArrowUpRight, FileText, AlertCircle, Sparkles, Plane, HeartPulse,
  Coffee, Baby, FileQuestion, UserCheck, AlertTriangle, ShieldCheck, Trash2, XCircle, RefreshCw, Award
} from "lucide-react";
import { cn } from "@/lib/utils";

const LEAVE_TYPES: LeaveType[] = [
  "Emergency Leave",
  "Week Off",
  "Comp-Off",
];

export default function LeavePage() {
  const { data, session, applyLeave, decideLeave, deleteLeave, refreshLeaves, refreshCompOffs } = useStore();
  const { isAdmin, isManager, isEmployee, uid, inScope } = useScope();
  const nameOf = useNames();

  const [tab, setTab] = useState<string>(isEmployee ? "mine" : "approvals");
  const [view, setView] = useState<"cards" | "table">("cards");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [refreshing, setRefreshing] = useState(false);

  // Sync latest leaves & comp-offs from MongoDB Atlas on mount
  useEffect(() => {
    refreshLeaves();
    refreshCompOffs();
  }, [refreshLeaves, refreshCompOffs]);

  // Modals & Slide-out Sheet
  const [applyOpen, setApplyOpen] = useState(false);
  const [applyDefaultType, setApplyDefaultType] = useState<LeaveType>("Emergency Leave");
  const [compOffOpen, setCompOffOpen] = useState(false);
  const [detailItem, setDetailItem] = useState<LeaveRequest | null>(null);
  const [rejectItem, setRejectItem] = useState<LeaveRequest | null>(null);

  // Support deep links like /leave?open=apply | compoff | weekoff or /leave?tab=compoff | approvals
  useEffect(() => {
    if (typeof window === "undefined") return;
    const sp = new URLSearchParams(window.location.search);
    const tabParam = sp.get("tab");
    const openParam = sp.get("open");
    if (tabParam && ["approvals", "mine", "all", "compoff", "balances", "policies"].includes(tabParam)) {
      setTab(tabParam);
    }
    if (openParam === "apply") {
      setApplyDefaultType("Emergency Leave");
      setApplyOpen(true);
    } else if (openParam === "weekoff") {
      setApplyDefaultType("Week Off");
      setApplyOpen(true);
    } else if (openParam === "compoff") {
      setCompOffOpen(true);
    }
  }, []);

  // Scoped requests
  const scopedLeaves = useMemo(() => {
    return data.leaves.filter((l) => inScope(l.employeeId));
  }, [data.leaves, inScope]);

  // Approvals awaiting current user
  const approvals = useMemo(() => {
    return scopedLeaves.filter(
      (l) =>
        l.employeeId !== uid &&
        l.employeeId !== session?.employeeId &&
        ((isManager && ["Submitted", "Manager Review", "Pending", "Pending Review"].includes(l.status)) ||
          (isAdmin && ["Submitted", "Manager Review", "HR Review", "Pending", "Pending Review"].includes(l.status)))
    );
  }, [scopedLeaves, uid, session?.employeeId, isManager, isAdmin]);

  // Employee's own leaves
  const myLeaves = useMemo(() => {
    return data.leaves.filter(
      (l) => l.employeeId === uid || (session?.employeeId && l.employeeId === session.employeeId)
    );
  }, [data.leaves, uid, session?.employeeId]);

  // All team requests with search & filter
  const filteredAll = useMemo(() => {
    return scopedLeaves.filter((l) => {
      if (typeFilter !== "all" && l.type !== typeFilter) return false;
      if (statusFilter !== "all" && l.status !== statusFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const emp = data.employees.find((e) => e.id === l.employeeId);
        const name = (emp?.name ?? "").toLowerCase();
        const dep = (emp?.department ?? "").toLowerCase();
        const reason = (l.reason ?? "").toLowerCase();
        return name.includes(q) || dep.includes(q) || reason.includes(q) || l.type.toLowerCase().includes(q);
      }
      return true;
    });
  }, [scopedLeaves, typeFilter, statusFilter, searchQuery, data.employees]);

  const todayIso = useMemo(() => {
    try {
      return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    } catch {
      return new Date().toISOString().slice(0, 10);
    }
  }, []);

  // Current user's balance & monthly accrual summary (allocated on attendance confirmation)
  const myBalances = data.leaveBalances[uid] ?? {
    "Emergency Leave": 0,
    "Emergency Leave Earned": 0,
    "Emergency Leave Used": 0,
    "Comp-Off": 0,
  };

  const currentEmp = useMemo(
    () => data.employees.find((e) => e.id === uid || e.id === session?.employeeId),
    [data.employees, uid, session?.employeeId]
  );

  const currentWeekOffPolicy = useMemo(() => getEmployeeWeekOffPolicy(currentEmp), [currentEmp]);

  const myLeaveSummary = useMemo(
    () => computeEmployeeLeaveSummary(uid, data.leaves, currentEmp?.joiningDate, myBalances, todayIso),
    [uid, data.leaves, currentEmp?.joiningDate, myBalances, todayIso]
  );

  const scopedEmployeeIds = useMemo(
    () => new Set(data.employees.filter((e) => inScope(e.id)).map((e) => e.id)),
    [data.employees, inScope]
  );

  const myCompOffRequests = useMemo(
    () => (data.compOffRequests || []).filter((r) => r.employeeId === uid || (session?.employeeId && r.employeeId === session.employeeId)),
    [data.compOffRequests, uid, session?.employeeId]
  );

  const scopedPendingCompOffs = useMemo(
    () => (data.compOffRequests || []).filter((r) => r.status === "Pending" && scopedEmployeeIds.has(r.employeeId)),
    [data.compOffRequests, scopedEmployeeIds]
  );

  // Staff currently on approved leave today
  const onLeaveToday = useMemo(() => {
    return scopedLeaves.filter((l) => l.status === "Approved" && l.startDate <= todayIso && l.endDate >= todayIso);
  }, [scopedLeaves, todayIso]);

  // Table Columns
  const tableColumns: Column<LeaveRequest>[] = [
    {
      key: "emp",
      header: "Employee",
      sortValue: (r) => nameOf(r.employeeId),
      render: (r) => (
        <Link href={`/employees/${r.employeeId}`} className="group flex items-center gap-2 hover:underline">
          <Person id={r.employeeId} />
          <ArrowUpRight className="h-3 w-3 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity" />
        </Link>
      ),
    },
    { key: "type", header: "Leave Type", render: (r) => <span className="font-semibold text-foreground">{r.type}</span> },
    {
      key: "dates",
      header: "Period",
      sortValue: (r) => r.startDate,
      render: (r) => `${fmtDate(r.startDate)} → ${fmtDate(r.endDate)}`,
    },
    {
      key: "days",
      header: "Duration",
      render: (r) => (
        <span className="font-semibold text-foreground">
          {r.days} {r.days === 1 ? "day" : "days"}
        </span>
      ),
    },
    {
      key: "reason",
      header: "Reason",
      render: (r) => <span className="block max-w-[200px] truncate text-muted-foreground">{r.reason}</span>,
      hideOnMobile: true,
    },
    {
      key: "status",
      header: "Status",
      render: (r) => {
        const rejReason =
          r.decisionNote ||
          r.timeline?.slice().reverse().find((t: any) => t.stage === "Rejected" && t.note)?.note;
        return (
          <div className="space-y-1">
            <StatusBadge status={r.status} />
            {r.status === "Rejected" && rejReason && (
              <p className="text-[10px] text-rose-600 dark:text-rose-400 italic max-w-[170px] truncate" title={rejReason}>
                "{rejReason}"
              </p>
            )}
          </div>
        );
      },
    },
    {
      key: "act",
      header: "",
      render: (r) => {
        const canApprove =
          r.employeeId !== uid &&
          r.employeeId !== session?.employeeId &&
          ((isManager && ["Submitted", "Manager Review", "Pending", "Pending Review"].includes(r.status)) ||
            (isAdmin && ["Submitted", "Manager Review", "HR Review", "Pending", "Pending Review"].includes(r.status)));

        return (
          <div className="flex items-center justify-end gap-1.5" onClick={(e) => e.stopPropagation()}>
            <Button
              size="sm"
              variant="ghost"
              className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
              onClick={() => setDetailItem(r)}
            >
              Details
            </Button>
            {canApprove && (
              <>
                <Button
                  size="sm"
                  className="h-7 text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
                  onClick={() => {
                    decideLeave(r.id, "Approved", isManager ? "Approved by Reporting Manager" : "Approved by HR Admin");
                    toast.success(`Leave request approved for ${nameOf(r.employeeId)}`);
                  }}
                >
                  Approve
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-7 text-xs text-rose-600 border-rose-200 hover:bg-rose-50"
                  onClick={(e) => {
                    e.stopPropagation();
                    setRejectItem(r);
                  }}
                >
                  Reject
                </Button>
              </>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <AppShell>
      <div>
        <PageHeader
          breadcrumb={["Time & Attendance", "Leave Management"]}
          title="Leave & Time-Off Management"
          description={
            isEmployee
              ? "Submit leave applications, track pending manager approvals, and monitor your personal leave balance."
              : "Review team leave applications, manage approval escalations, verify balances, and manage time-off policies."
          }
          actions={
            <>
              <Button
                variant="outline"
                size="sm"
                disabled={refreshing}
                onClick={async () => {
                  setRefreshing(true);
                  await Promise.all([refreshLeaves(true), refreshCompOffs(true)]);
                  toast.success("Leave & Comp-Off data synchronized with database");
                  setRefreshing(false);
                }}
                className="gap-1.5 text-xs shadow-sm"
              >
                <RefreshCw className={cn("h-3.5 w-3.5", refreshing && "animate-spin")} /> Refresh
              </Button>
              {!isEmployee && (
                <Button
                  variant="outline"
                  size="sm"
                  className="gap-1.5 text-xs shadow-sm"
                  onClick={() =>
                    exportCsv(
                      "leave-requests.csv",
                      ["Employee ID", "Employee Name", "Type", "Start Date", "End Date", "Days", "Reason", "Status"],
                      scopedLeaves.map((l) => [
                        l.employeeId,
                        nameOf(l.employeeId),
                        l.type,
                        l.startDate,
                        l.endDate,
                        l.days,
                        l.reason,
                        l.status,
                      ])
                    )
                  }
                >
                  <Download className="h-3.5 w-3.5" /> Export CSV
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5 text-xs shadow-sm border-purple-500/30 bg-purple-500/5 text-purple-700 hover:bg-purple-500/10 dark:text-purple-300"
                onClick={() => setCompOffOpen(true)}
              >
                <Award className="h-3.5 w-3.5" /> Request Comp-Off
              </Button>
              {currentWeekOffPolicy.mode === "flexible" && (
                <Button
                  variant="outline"
                  size="sm"
                  className="gap-1.5 text-xs shadow-sm border-emerald-500/30 bg-emerald-500/5 text-emerald-700 hover:bg-emerald-500/10 dark:text-emerald-300"
                  onClick={() => {
                    setApplyDefaultType("Week Off");
                    setApplyOpen(true);
                  }}
                >
                  <Sparkles className="h-3.5 w-3.5" /> Apply Week Off (Auto-Approved)
                </Button>
              )}
              <Button
                size="sm"
                className="gap-1.5 text-xs shadow-sm bg-primary hover:bg-primary/90 text-primary-foreground"
                onClick={() => {
                  setApplyDefaultType("Emergency Leave");
                  setApplyOpen(true);
                }}
              >
                <Plus className="h-3.5 w-3.5" /> Apply for Leave
              </Button>
            </>
          }
        />

        {/* Top KPI Cards Row */}
        <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
          <KpiCard
            label="Emergency Leave"
            value={`${myLeaveSummary.availableThisMonth} / 1 Month`}
            hint="Allocated on attendance confirm"
            icon={<AlertTriangle className="h-4 w-4 text-amber-500" />}
          />
          <KpiCard
            label="Leaves Earned"
            value={`${myLeaveSummary.leavesEarned} ${myLeaveSummary.leavesEarned === 1 ? "Day" : "Days"}`}
            hint="Added after confirmation (+1/mo)"
            icon={<CalendarDays className="h-4 w-4 text-blue-600" />}
          />
          <KpiCard
            label="Leaves Used"
            value={`${myLeaveSummary.leavesUsed} Days`}
            hint={`Approved in ${myLeaveSummary.year}`}
            icon={<CheckCircle2 className="h-4 w-4 text-rose-500" />}
          />
          <KpiCard
            label="Total Leaves Remaining"
            value={`${myLeaveSummary.totalRemaining} Days`}
            hint="No carry-forward permitted"
            icon={<ShieldCheck className="h-4 w-4 text-emerald-600" />}
          />
          <KpiCard
            label="Comp-Offs Earned"
            value={`${myLeaveSummary.compOffEarned} ${myLeaveSummary.compOffEarned === 1 ? "Day" : "Days"}`}
            hint={`${myLeaveSummary.compOffRemaining} available · ${myLeaveSummary.compOffUsed} used`}
            icon={<Award className="h-4 w-4 text-purple-600" />}
            onClick={() => setTab("compoff")}
          />
          {!isEmployee && (
            <KpiCard
              label="Awaiting My Approval"
              value={String(approvals.length + scopedPendingCompOffs.length)}
              hint={`${approvals.length} leave · ${scopedPendingCompOffs.length} comp-off`}
              icon={<Hourglass className="h-4 w-4 text-amber-600" />}
              onClick={() => setTab(approvals.length > 0 ? "approvals" : "compoff")}
            />
          )}
          {!isEmployee && (
            <KpiCard
              label="On Leave Today"
              value={String(onLeaveToday.length)}
              hint={onLeaveToday.length > 0 ? `${onLeaveToday.length} staff out today` : "Full team present"}
              icon={<UserCheck className="h-4 w-4 text-emerald-600" />}
            />
          )}
        </div>

        {/* Tabs Shell */}
        <TabsShell
          tabs={[
            { key: "approvals", label: `Approvals (${approvals.length})`, hidden: isEmployee },
            { key: "compoff", label: `Comp-Offs (${isEmployee ? myCompOffRequests.length : scopedPendingCompOffs.length})` },
            { key: "mine", label: `My Leaves (${myLeaves.length})` },
            { key: "all", label: isManager ? `Team Requests (${filteredAll.length})` : `All Requests (${filteredAll.length})`, hidden: isEmployee },
            { key: "balances", label: "Leave Balances" },
            { key: "policies", label: `Company Policies (${data.leavePolicies.length})` },
          ]}
          active={tab}
          onChange={(t) => {
            setTab(t);
            setSearchQuery("");
          }}
        >
          {/* TAB 1: PENDING APPROVALS */}
          {tab === "approvals" && (
            <div className="space-y-4">
              <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3.5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="font-semibold text-foreground text-sm">Actionable Leave Requests</h3>
                  <p className="text-xs text-muted-foreground">
                    Applications currently pending your approval level.
                  </p>
                </div>

                <div className="flex items-center rounded-lg border border-border bg-muted/40 p-0.5">
                  <Button
                    variant={view === "cards" ? "default" : "ghost"}
                    size="sm"
                    onClick={() => setView("cards")}
                    className="h-7 gap-1 px-2.5 text-xs font-medium"
                  >
                    <LayoutGrid className="h-3.5 w-3.5" />
                    Cards
                  </Button>
                  <Button
                    variant={view === "table" ? "default" : "ghost"}
                    size="sm"
                    onClick={() => setView("table")}
                    className="h-7 gap-1 px-2.5 text-xs font-medium"
                  >
                    <List className="h-3.5 w-3.5" />
                    Table
                  </Button>
                </div>
              </div>

              {approvals.length === 0 ? (
                <div className="space-y-6">
                  <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-card p-8 text-center">
                    <CheckCircle2 className="h-10 w-10 text-emerald-500 mb-2" />
                    <p className="text-sm font-semibold text-foreground">Zero Pending Approvals</p>
                    <p className="text-xs text-muted-foreground mt-1 mb-3">
                      You have reviewed all pending leave requests for your team.
                    </p>
                    {scopedLeaves.length > 0 && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setTab("all")}
                        className="text-xs gap-1.5"
                      >
                        <List className="h-3.5 w-3.5" /> View Full Leave Register ({scopedLeaves.length})
                      </Button>
                    )}
                  </div>

                  {/* SHOW ALL TEAM REQUESTS & DECISIONS DIRECTLY */}
                  {scopedLeaves.length > 0 && (
                    <div className="space-y-3 pt-2">
                      <div className="flex items-center justify-between">
                        <div>
                          <h4 className="font-semibold text-foreground text-sm flex items-center gap-2">
                            <span>All Team Leave Records</span>
                            <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-semibold text-primary">
                              {scopedLeaves.length} Total
                            </span>
                          </h4>
                          <p className="text-xs text-muted-foreground">
                            Processed and historical leave requests (Approved, Rejected, etc.).
                          </p>
                        </div>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setTab("all")}
                          className="h-7 text-xs text-primary hover:underline"
                        >
                          Advanced Filters & Search →
                        </Button>
                      </div>

                      {view === "cards" ? (
                        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                          {scopedLeaves.map((req) => (
                            <LeaveRequestCard
                              key={req.id}
                              request={req}
                              isOwn={req.employeeId === uid}
                              canApprove={false}
                              onApprove={() => {}}
                              onReject={() => {}}
                              onViewDetails={() => setDetailItem(req)}
                            />
                          ))}
                        </div>
                      ) : (
                        <DataTable
                          columns={tableColumns}
                          rows={scopedLeaves}
                          rowKey={(r) => r.id}
                          onRowClick={setDetailItem}
                        />
                      )}
                    </div>
                  )}
                </div>
              ) : view === "cards" ? (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {approvals.map((req) => (
                    <LeaveRequestCard
                      key={req.id}
                      request={req}
                      isOwn={req.employeeId === uid}
                      canApprove={true}
                      onApprove={() => {
                        decideLeave(req.id, "Approved", isManager ? "Approved by Manager" : "Approved by HR Admin");
                        toast.success(`Leave approved for ${nameOf(req.employeeId)}`);
                      }}
                      onReject={() => setRejectItem(req)}
                      onViewDetails={() => setDetailItem(req)}
                    />
                  ))}
                </div>
              ) : (
                <DataTable columns={tableColumns} rows={approvals} rowKey={(r) => r.id} onRowClick={setDetailItem} />
              )}
            </div>
          )}

          {/* TAB: COMP-OFFS & APPROVALS */}
          {tab === "compoff" && (
            <div className="space-y-4">
              <div className="flex flex-col gap-3 rounded-2xl border border-purple-200/70 bg-purple-50/40 p-4 dark:border-purple-900/50 dark:bg-purple-950/20 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1">
                  <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                    <Award className="h-4 w-4 text-purple-600 dark:text-purple-400" />
                    Compensational Off (Comp-Off) Credits
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Request Comp-Off credits for working on Sundays, chosen Week Offs, or Public Holidays. Approved credits can be availed via Apply for Leave → Comp-Off.
                  </p>
                </div>
                <Button
                  size="sm"
                  onClick={() => setCompOffOpen(true)}
                  className="gap-1.5 text-xs bg-purple-600 hover:bg-purple-700 text-white shrink-0"
                >
                  <Plus className="h-3.5 w-3.5" /> Request Comp-Off
                </Button>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <KpiCard
                  label="My Comp-Offs Earned"
                  value={`${myLeaveSummary.compOffEarned}d`}
                  hint="Total approved credits"
                  icon={<Award className="h-4 w-4 text-purple-600" />}
                />
                <KpiCard
                  label="My Comp-Offs Available"
                  value={`${myLeaveSummary.compOffRemaining}d`}
                  hint={`${myLeaveSummary.compOffUsed}d used`}
                  icon={<CheckCircle2 className="h-4 w-4 text-emerald-600" />}
                />
                <KpiCard
                  label="Pending Requests"
                  value={String(myCompOffRequests.filter((r) => r.status === "Pending").length)}
                  hint="Awaiting review"
                  icon={<Hourglass className="h-4 w-4 text-amber-500" />}
                />
              </div>

              {!isEmployee && (
                <CompOffApprovalsCard
                  scopedIds={scopedEmployeeIds}
                  maxItems={50}
                  title={isManager ? "Team Comp-Off Requests & Approvals" : "Company Comp-Offs & Approvals"}
                />
              )}

              <div className="space-y-3">
                <h4 className="text-sm font-semibold text-foreground">My Comp-Off Credit Requests</h4>
                {myCompOffRequests.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-border bg-card p-8 text-center">
                    <Award className="mx-auto h-9 w-9 text-muted-foreground/60 mb-2" />
                    <p className="text-sm font-semibold text-foreground">No Comp-Off Requests Yet</p>
                    <p className="text-xs text-muted-foreground mt-1 mb-3">
                      Worked on a Sunday, Holiday, or your Week Off day? Claim your compensatory off credit here.
                    </p>
                    <Button size="sm" variant="outline" onClick={() => setCompOffOpen(true)} className="gap-1.5 text-xs">
                      <Plus className="h-3.5 w-3.5" /> Request Comp-Off
                    </Button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                    {myCompOffRequests.map((co) => (
                      <div key={co.id} className="rounded-2xl border border-border bg-card p-4 shadow-sm space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <p className="text-xs font-bold text-foreground">Worked: {fmtDate(co.workedDate)}</p>
                            <p className="text-[11px] text-muted-foreground">
                              {co.dayType} · +{co.days} Day{co.days === 1 ? "" : "s"}
                            </p>
                          </div>
                          <StatusBadge status={co.status} />
                        </div>
                        <p className="rounded-xl bg-muted/40 p-2.5 text-xs text-muted-foreground">{co.reason}</p>
                        {co.decisionNote && (
                          <p className="text-[11px] text-muted-foreground italic">
                            Note: &ldquo;{co.decisionNote}&rdquo; {co.reviewedBy ? `· ${co.reviewedBy}` : ""}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: MY LEAVE REQUESTS */}
          {tab === "mine" && (
            <div className="space-y-4">
              <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3.5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="font-semibold text-foreground text-sm">Your Leave History</h3>
                  <p className="text-xs text-muted-foreground">All leaves submitted by your profile.</p>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    className="h-8.5 gap-1.5 text-xs font-medium"
                    onClick={() => setApplyOpen(true)}
                  >
                    <Plus className="h-3.5 w-3.5" /> Apply New Leave
                  </Button>

                  <div className="flex items-center rounded-lg border border-border bg-muted/40 p-0.5">
                    <Button
                      variant={view === "cards" ? "default" : "ghost"}
                      size="sm"
                      onClick={() => setView("cards")}
                      className="h-7 gap-1 px-2.5 text-xs font-medium"
                    >
                      <LayoutGrid className="h-3.5 w-3.5" />
                      Cards
                    </Button>
                    <Button
                      variant={view === "table" ? "default" : "ghost"}
                      size="sm"
                      onClick={() => setView("table")}
                      className="h-7 gap-1 px-2.5 text-xs font-medium"
                    >
                      <List className="h-3.5 w-3.5" />
                      Table
                    </Button>
                  </div>
                </div>
              </div>

              {myLeaves.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-card p-12 text-center">
                  <CalendarDays className="h-10 w-10 text-muted-foreground/60 mb-2" />
                  <p className="text-sm font-semibold text-foreground">No Leave Requests</p>
                  <p className="text-xs text-muted-foreground mt-1 mb-4">
                    You haven't submitted any leave applications yet.
                  </p>
                  <Button size="sm" onClick={() => setApplyOpen(true)} className="gap-1.5 text-xs">
                    <Plus className="h-3.5 w-3.5" /> Apply for Leave
                  </Button>
                </div>
              ) : view === "cards" ? (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {myLeaves.map((req) => (
                    <LeaveRequestCard
                      key={req.id}
                      request={req}
                      isOwn={true}
                      canApprove={false}
                      onApprove={() => {}}
                      onReject={() => {}}
                      onViewDetails={() => setDetailItem(req)}
                    />
                  ))}
                </div>
              ) : (
                <DataTable
                  columns={tableColumns.filter((c) => c.key !== "act")}
                  rows={myLeaves}
                  rowKey={(r) => r.id}
                  onRowClick={setDetailItem}
                />
              )}
            </div>
          )}

          {/* TAB 3: ALL / TEAM REQUESTS */}
          {tab === "all" && (
            <div className="space-y-4">
              {/* Filter Toolbar */}
              <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-3.5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="relative w-56 sm:w-64">
                    <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      placeholder="Search employee, team, reason..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="h-8.5 pl-8 text-xs"
                    />
                  </div>
                  <Sel
                    value={typeFilter}
                    onChange={setTypeFilter}
                    className="h-8.5 w-40 text-xs"
                    options={[{ value: "all", label: "All Leave Types" }, ...LEAVE_TYPES]}
                  />
                  <Sel
                    value={statusFilter}
                    onChange={setStatusFilter}
                    className="h-8.5 w-40 text-xs"
                    options={[
                      { value: "all", label: "All Statuses" },
                      "Submitted",
                      "Manager Review",
                      "HR Review",
                      "Approved",
                      "Rejected",
                      "Clarification",
                    ]}
                  />
                  {(searchQuery || typeFilter !== "all" || statusFilter !== "all") && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setSearchQuery("");
                        setTypeFilter("all");
                        setStatusFilter("all");
                      }}
                      className="h-8.5 text-xs text-muted-foreground hover:text-foreground"
                    >
                      Reset
                    </Button>
                  )}
                </div>

                <div className="flex items-center rounded-lg border border-border bg-muted/40 p-0.5">
                  <Button
                    variant={view === "cards" ? "default" : "ghost"}
                    size="sm"
                    onClick={() => setView("cards")}
                    className="h-7 gap-1 px-2.5 text-xs font-medium"
                  >
                    <LayoutGrid className="h-3.5 w-3.5" />
                    Cards
                  </Button>
                  <Button
                    variant={view === "table" ? "default" : "ghost"}
                    size="sm"
                    onClick={() => setView("table")}
                    className="h-7 gap-1 px-2.5 text-xs font-medium"
                  >
                    <List className="h-3.5 w-3.5" />
                    Table
                  </Button>
                </div>
              </div>

              {filteredAll.length === 0 ? (
                <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-card p-12 text-center">
                  <CalendarDays className="h-10 w-10 text-muted-foreground/60 mb-2" />
                  <p className="text-sm font-semibold text-foreground">No Leave Requests Found</p>
                  <p className="text-xs text-muted-foreground mt-1">
                    Try adjusting your filters or search criteria.
                  </p>
                </div>
              ) : view === "cards" ? (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {filteredAll.map((req) => {
                    const canApprove =
                      req.employeeId !== uid &&
                      ((isManager && ["Submitted", "Manager Review"].includes(req.status)) ||
                        (isAdmin && ["Submitted", "Manager Review", "HR Review"].includes(req.status)));

                    return (
                      <LeaveRequestCard
                        key={req.id}
                        request={req}
                        isOwn={req.employeeId === uid}
                        canApprove={canApprove}
                        onApprove={() => {
                          decideLeave(req.id, "Approved", isManager ? "Approved by Manager" : "Approved by HR Admin");
                          toast.success(`Leave approved for ${nameOf(req.employeeId)}`);
                        }}
                        onReject={() => setRejectItem(req)}
                        onViewDetails={() => setDetailItem(req)}
                      />
                    );
                  })}
                </div>
              ) : (
                <DataTable columns={tableColumns} rows={filteredAll} rowKey={(r) => r.id} onRowClick={setDetailItem} />
              )}
            </div>
          )}

          {/* TAB 4: LEAVE BALANCES */}
          {tab === "balances" && (
            <div className="space-y-6">
              {/* User's Personal Balance Overview */}
              <div className="rounded-2xl border border-border bg-card p-5 shadow-sm">
                <div className="mb-4">
                  <h3 className="font-semibold text-foreground text-sm">Your Emergency Leave Summary ({myLeaveSummary.year})</h3>
                  <p className="text-xs text-muted-foreground">Starts at 0 · +1 leave allocated upon monthly attendance confirmation.</p>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <BalanceMetricCard
                    type="Emergency Leave (Remaining)"
                    available={myLeaveSummary.totalRemaining}
                    total={myLeaveSummary.leavesEarned}
                    color="blue"
                  />
                  <BalanceMetricCard
                    type="Leaves Used This Year"
                    available={myLeaveSummary.leavesUsed}
                    total={myLeaveSummary.leavesEarned}
                    color="amber"
                  />
                  <BalanceMetricCard
                    type="Comp-Off"
                    available={myLeaveSummary.compOffRemaining}
                    total={Math.max(2, myLeaveSummary.compOffRemaining)}
                    color="purple"
                  />
                </div>
              </div>

              {/* Team Roster Leave Balances (for managers & admins) */}
              {!isEmployee && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <h3 className="font-semibold text-foreground text-sm">Team Quota Matrix</h3>
                      <p className="text-xs text-muted-foreground">Confirmation-allocated balance (+1 on confirm), used, and remaining.</p>
                    </div>
                  </div>

                  <div className="overflow-x-auto rounded-2xl border border-border bg-card shadow-sm">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-muted/50 text-[11px] font-semibold uppercase text-muted-foreground border-b border-border">
                        <tr>
                          <th className="px-4 py-3">Employee</th>
                          <th className="px-4 py-3">Department</th>
                          <th className="px-4 py-3 text-center">Earned (1/mo)</th>
                          <th className="px-4 py-3 text-center">Used</th>
                          <th className="px-4 py-3 text-center">Comp-Off</th>
                          <th className="px-4 py-3 text-right">Total Remaining</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {data.employees
                          .filter((e) => inScope(e.id))
                          .slice(0, 30)
                          .map((e) => {
                            const b = data.leaveBalances[e.id] ?? {};
                            const sum = computeEmployeeLeaveSummary(e.id, data.leaves, e.joiningDate, b, todayIso);

                            return (
                              <tr key={e.id} className="hover:bg-muted/30 transition-colors">
                                <td className="px-4 py-3 font-medium">
                                  <Link href={`/employees/${e.id}`} className="hover:underline flex items-center gap-2">
                                    <EmployeeAvatar id={e.id} name={e.name} size={28} />
                                    <span>{e.name}</span>
                                  </Link>
                                </td>
                                <td className="px-4 py-3 text-muted-foreground">{e.department}</td>
                                <td className="px-4 py-3 text-center font-semibold text-blue-700 dark:text-blue-400">
                                  {sum.leavesEarned}
                                </td>
                                <td className="px-4 py-3 text-center font-semibold text-amber-700 dark:text-amber-400">
                                  {sum.leavesUsed}
                                </td>
                                <td className="px-4 py-3 text-center font-semibold text-purple-700 dark:text-purple-400">
                                  {sum.compOffRemaining}
                                </td>
                                <td className="px-4 py-3 text-right font-bold text-foreground">
                                  <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] text-primary">
                                    {sum.totalRemaining} Days
                                  </span>
                                </td>
                              </tr>
                            );
                          })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 5: LEAVE POLICIES */}
          {tab === "policies" && (
            <div className="space-y-5">
              <div>
                <h3 className="text-base font-semibold text-foreground">GVK Edutech Holidays, Leaves &amp; Login Policies</h3>
                <p className="text-xs text-muted-foreground">Official employment terms from Annexure A, B &amp; C.</p>
              </div>

              {/* Official Policy Rules Matrix */}
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                <div className="rounded-2xl border border-border bg-card p-5 shadow-sm space-y-2">
                  <div className="flex items-center justify-between">
                    <h4 className="font-semibold text-sm text-foreground">Holidays &amp; Monthly Off</h4>
                    <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-semibold text-primary">12 Public / Yr</span>
                  </div>
                  <ul className="space-y-1.5 text-xs text-muted-foreground list-disc pl-4">
                    <li><strong className="text-foreground">{GVK_POLICY.publicHolidaysPerYear} public holidays</strong> granted per calendar year (location-based).</li>
                    <li><strong className="text-foreground">{GVK_POLICY.monthlyHolidaysPerMonth} monthly day off</strong> per month apart from Sundays &amp; public holidays, sanctioned by Regional Director / Operations Head.</li>
                  </ul>
                </div>

                <div className="rounded-2xl border border-border bg-card p-5 shadow-sm space-y-2">
                  <div className="flex items-center justify-between">
                    <h4 className="font-semibold text-sm text-foreground">Leave Quota &amp; Procedure</h4>
                    <span className="rounded-full bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">No Carry Forward</span>
                  </div>
                  <ul className="space-y-1.5 text-xs text-muted-foreground list-disc pl-4">
                    <li><strong className="text-foreground">1st Year:</strong> Max 1 leave/month. Extra leaves = Loss of Pay (LOP).</li>
                    <li><strong className="text-foreground">After Confirmation:</strong> 10 leaves / 12 months (max 1/month for first 11 months; balance in 12th month or encashed).</li>
                    <li><strong className="text-foreground">1-Day Advance Approval:</strong> Required by RD / Operations Head (except accident/demise). Unsanctioned = LOP &amp; breach.</li>
                    <li><strong className="text-foreground">5 Consecutive Days Absence:</strong> Unapproved absence or overstay = deemed abandonment.</li>
                  </ul>
                </div>

                <div className="rounded-2xl border border-border bg-card p-5 shadow-sm space-y-2">
                  <div className="flex items-center justify-between">
                    <h4 className="font-semibold text-sm text-foreground">Login, Late &amp; LOP Policy</h4>
                    <span className="rounded-full bg-rose-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-rose-700 dark:text-rose-300">{GVK_POLICY.shiftLabel}</span>
                  </div>
                  <ul className="space-y-1.5 text-xs text-muted-foreground list-disc pl-4">
                    <li><strong className="text-foreground">Grace Time:</strong> Up to 10 mins (10:10 AM) for 3 logins/month.</li>
                    <li><strong className="text-foreground">10:11 AM – 12:00 PM:</strong> Considered a late login.</li>
                    <li><strong className="text-foreground">After 12:00 noon:</strong> Half-day salary cut.</li>
                    <li><strong className="text-foreground">Late Logins:</strong> Tracked for attendance review (no automatic 3-lates LOP deduction in payroll).</li>
                    <li><strong className="text-foreground">Salary Discussions:</strong> Held only in <strong className="text-foreground">{GVK_POLICY.salaryDiscussionMonth}</strong>.</li>
                  </ul>
                </div>
              </div>

              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {data.leavePolicies.map((p) => (
                  <LeavePolicyCard key={p.id} policy={p} />
                ))}
              </div>
            </div>
          )}
        </TabsShell>

        {/* DIALOG: Apply for Leave / Week Off */}
        <ApplyLeaveDialog
          open={applyOpen}
          defaultType={applyDefaultType}
          balances={myBalances}
          onOpenChange={setApplyOpen}
          onSubmit={async (leaveData) => {
            const res = await applyLeave(leaveData);
            if (!res.ok) {
              toast.error(res.error || "Could not submit application");
              return false;
            }
            setApplyOpen(false);
            setTab("mine");
            toast.success(
              res.autoApproved
                ? "Week Off auto-approved per employee-choice policy!"
                : "Leave application submitted successfully for review"
            );
            return true;
          }}
        />

        {/* DIALOG: Request Comp-Off Credit */}
        <RequestCompOffDialog open={compOffOpen} onOpenChange={setCompOffOpen} />

        {/* SLIDE-OUT SHEET: Leave Details & Audit Timeline */}
        <Sheet open={!!detailItem} onOpenChange={(v) => !v && setDetailItem(null)}>
          <SheetContent className="w-full sm:max-w-md overflow-y-auto">
            {detailItem && (
              <LeaveDetailSheetContent
                request={detailItem}
                isManager={isManager}
                isAdmin={isAdmin}
                uid={uid}
                onApprove={() => {
                  decideLeave(detailItem.id, "Approved", isManager ? "Approved by Manager" : "Approved by HR Admin");
                  toast.success(`Leave request approved`);
                  setDetailItem(null);
                }}
                onReject={() => {
                  const target = detailItem;
                  setDetailItem(null);
                  setTimeout(() => {
                    setRejectItem(target);
                  }, 60);
                }}
                onDelete={() => {
                  deleteLeave(detailItem.id);
                  toast.success("Leave request deleted");
                  setDetailItem(null);
                }}
              />
            )}
          </SheetContent>
        </Sheet>

        {/* MODAL: Reject Leave Request with Required Explanation */}
        <RejectLeaveDialog
          open={!!rejectItem}
          request={rejectItem}
          onOpenChange={(v) => !v && setRejectItem(null)}
          onConfirmReject={(reason) => {
            if (rejectItem) {
              decideLeave(rejectItem.id, "Rejected", reason);
              toast.error("Leave request rejected with explanation");
              setRejectItem(null);
              if (detailItem?.id === rejectItem.id) {
                setDetailItem(null);
              }
            }
          }}
        />
      </div>
    </AppShell>
  );
}

/* =========================================================================================
 * COMPONENT: LeaveRequestCard (Rich custom card layout)
 * ========================================================================================= */
function LeaveRequestCard({
  request,
  isOwn,
  canApprove,
  onApprove,
  onReject,
  onViewDetails,
}: {
  request: LeaveRequest;
  isOwn: boolean;
  canApprove: boolean;
  onApprove: () => void;
  onReject: () => void;
  onViewDetails: () => void;
}) {
  const { data, session, deleteLeave } = useStore();
  const emp = data.employees.find((e) => e.id === request.employeeId);

  // Status dot color
  const dotColor = {
    Approved: "bg-emerald-500",
    Submitted: "bg-amber-500",
    "Manager Review": "bg-amber-500",
    "HR Review": "bg-blue-500",
    Rejected: "bg-rose-500",
    Clarification: "bg-purple-500",
  }[request.status] ?? "bg-slate-400";

  return (
    <div className="group relative flex flex-col justify-between rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm transition-all duration-200 dark:bg-card dark:border-border hover:shadow-md">
      <div>
        {/* Top Header */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="relative">
              <div
                className="flex h-12 w-12 items-center justify-center rounded-xl font-bold text-white text-base shadow-sm"
                style={{ backgroundColor: avatarColor(request.employeeId) }}
              >
                {initials(emp?.name || request.employeeId)}
              </div>
              <span
                className={cn(
                  "absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full ring-2 ring-white dark:ring-slate-900",
                  dotColor
                )}
                title={request.status}
              />
            </div>

            <div className="min-w-0">
              <Link
                href={`/employees/${request.employeeId}`}
                className="group/link flex items-center gap-1 font-semibold text-foreground hover:text-primary transition-colors text-[14px]"
              >
                <span className="truncate">{emp?.name || request.employeeId}</span>
                <ArrowUpRight className="h-3.5 w-3.5 text-muted-foreground opacity-60 group-hover/link:opacity-100 transition-opacity" />
              </Link>
              <div className="mt-1 flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center gap-1 rounded-md bg-purple-50 px-2 py-0.5 text-[11px] font-medium text-purple-700 dark:bg-purple-950/40 dark:text-purple-300">
                  <Shield className="h-2.5 w-2.5" />
                  {emp?.designation || "Staff"}
                </span>
                <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                  <Building2 className="h-2.5 w-2.5" />
                  {emp?.department || "Operations"}
                </span>
              </div>
            </div>
          </div>

          <StatusBadge status={request.status} />
        </div>

        {/* Divider */}
        <div className="my-3.5 border-t border-slate-100 dark:border-slate-800" />

        {/* Leave Dates Highlight Banner */}
        <div className="mb-3.5 flex items-center justify-between rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs text-foreground dark:bg-muted/30">
          <div className="flex items-center gap-2">
            <Calendar className="h-4 w-4 text-primary" />
            <span className="font-semibold text-foreground">
              {fmtDate(request.startDate)}
              {request.startDate !== request.endDate ? ` → ${fmtDate(request.endDate)}` : ""}
            </span>
          </div>
          <span className="inline-flex items-center gap-1 rounded bg-white px-2.5 py-0.5 text-[11px] font-bold text-primary border border-slate-200 dark:bg-card dark:border-slate-800">
            {request.days} {request.days === 1 ? "Day" : "Days"}
          </span>
        </div>

        {/* 3 Metric Boxes */}
        <div className="grid grid-cols-3 gap-2">
          {/* Box 1: Category */}
          <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-2.5 text-center dark:border-slate-800 dark:bg-muted/20">
            <p className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">Category</p>
            <p className="mt-0.5 truncate text-[11px] font-bold text-slate-900 dark:text-white">
              {request.type.replace(" Leave", "")}
            </p>
          </div>

          {/* Box 2: Duration */}
          <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-2.5 text-center dark:border-slate-800 dark:bg-muted/20">
            <p className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">Duration</p>
            <p className="mt-0.5 text-sm font-bold text-primary">
              {request.days}d {request.halfDay ? "(Half)" : "(Full)"}
            </p>
          </div>

          {/* Box 3: Stage */}
          <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-2.5 text-center dark:border-slate-800 dark:bg-muted/20">
            <p className="text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">Reviewer</p>
            <p className="mt-0.5 truncate text-[11px] font-bold text-slate-800 dark:text-slate-200">
              {request.status.replace(" Review", "")}
            </p>
          </div>
        </div>

        {/* Reason Box */}
        <div className="mt-3.5 rounded-xl bg-slate-50 p-2.5 text-xs text-foreground dark:bg-muted/30">
          <p className="text-muted-foreground italic">"{request.reason}"</p>
        </div>

        {/* Rejection Comment Box Display on Employee Leave Card */}
        {request.status === "Rejected" && (() => {
          const rejectionReason =
            request.decisionNote?.trim() ||
            request.timeline?.slice().reverse().find((t) => t.stage === "Rejected" && t.note?.trim())?.note?.trim();
          if (!rejectionReason) return null;
          return (
            <div className="mt-3 rounded-xl border border-rose-300 bg-rose-50/90 p-3 text-xs text-rose-950 shadow-xs dark:bg-rose-950/40 dark:border-rose-800 dark:text-rose-200">
              <div className="flex items-center justify-between gap-1.5 mb-1.5 text-xs font-bold text-rose-900 dark:text-rose-200">
                <span className="flex items-center gap-1.5">
                  <XCircle className="h-4 w-4 text-rose-600 dark:text-rose-400 shrink-0" />
                  <span>Rejection Comment:</span>
                </span>
                {request.reviewedBy && (
                  <span className="text-[11px] font-normal text-rose-700/90 dark:text-rose-300">
                    By {request.reviewedBy}
                  </span>
                )}
              </div>
              <div className="rounded-lg bg-white/95 p-2.5 text-xs font-medium text-rose-950 shadow-2xs border border-rose-200/80 dark:bg-rose-950/80 dark:text-rose-100 dark:border-rose-900/60">
                <p className="italic leading-relaxed">"{rejectionReason}"</p>
              </div>
            </div>
          );
        })()}

        {request.managerDecision && (
          <div className="mt-2 flex items-center gap-1.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>Manager: {request.managerDecision}</span>
          </div>
        )}
      </div>

      {/* Footer / Actions */}
      <div className="mt-4 pt-3.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
        <button
          onClick={onViewDetails}
          className="text-[11px] font-medium text-muted-foreground hover:text-primary transition-colors flex items-center gap-1"
        >
          <Clock className="h-3 w-3" /> Audit Timeline
        </button>

        <div className="flex items-center gap-1.5">
          {canApprove ? (
            <>
              <Button
                size="sm"
                className="h-7 px-2.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm"
                onClick={(e) => {
                  e.stopPropagation();
                  onApprove();
                }}
              >
                <Check className="mr-1 h-3 w-3" /> Approve
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="h-7 px-2 text-xs text-rose-600 border-rose-200 hover:bg-rose-50 dark:border-rose-900"
                onClick={(e) => {
                  e.stopPropagation();
                  onReject();
                }}
              >
                Reject
              </Button>
            </>
          ) : (
            <Button
              size="sm"
              variant="ghost"
              className="h-7 px-2.5 text-xs text-muted-foreground hover:text-foreground"
              onClick={onViewDetails}
            >
              View Sheet
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

/* =========================================================================================
 * COMPONENT: BalanceMetricCard
 * ========================================================================================= */
function BalanceMetricCard({
  type,
  available,
  total,
  color,
}: {
  type: string;
  available: number;
  total: number;
  color: "amber" | "rose" | "blue" | "purple";
}) {
  const percent = Math.min(100, Math.round((available / Math.max(1, total)) * 100));

  const colorStyles = {
    amber: "text-amber-700 dark:text-amber-400 bg-amber-500",
    rose: "text-rose-700 dark:text-rose-400 bg-rose-500",
    blue: "text-blue-700 dark:text-blue-400 bg-blue-500",
    purple: "text-purple-700 dark:text-purple-400 bg-purple-500",
  }[color];

  return (
    <div className="rounded-xl border border-slate-200/90 bg-white p-3.5 shadow-sm dark:bg-card dark:border-border">
      <div className="flex justify-between items-start">
        <div>
          <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">{type}</p>
          <p className="text-xl font-bold text-foreground mt-0.5">
            {available} <span className="text-xs font-normal text-muted-foreground">/ {total} Days</span>
          </p>
        </div>
      </div>
      <div className="mt-3 space-y-1">
        <div className="h-1.5 w-full rounded-full bg-slate-100 overflow-hidden dark:bg-slate-800">
          <div
            className={cn("h-full rounded-full transition-all", colorStyles.split(" ")[2])}
            style={{ width: `${percent}%` }}
          />
        </div>
        <p className="text-[10px] text-right font-medium text-muted-foreground">{percent}% balance remaining</p>
      </div>
    </div>
  );
}

/* =========================================================================================
 * COMPONENT: LeavePolicyCard
 * ========================================================================================= */
function LeavePolicyCard({ policy }: { policy: LeavePolicy }) {
  return (
    <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm dark:bg-card dark:border-border flex flex-col justify-between">
      <div>
        <div className="flex items-start justify-between gap-2">
          <h4 className="font-semibold text-foreground text-sm">{policy.type}</h4>
          <span className="shrink-0 inline-flex items-center rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary">
            {policy.annualEntitlement > 0 ? `${policy.annualEntitlement} Days / 12 Mos` : "Approved Holiday Work"}
          </span>
        </div>
        <p className="mt-2 rounded-lg bg-slate-50 px-2.5 py-2 text-[11px] leading-relaxed text-slate-700 dark:bg-muted/40 dark:text-muted-foreground">
          {policy.accrual}
        </p>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
        <div>
          <span className="text-muted-foreground text-[10px] uppercase">Carry Forward</span>
          <p className="font-semibold text-foreground">
            {policy.carryForwardCap > 0 ? `Max ${policy.carryForwardCap} days` : "No carry forward"}
          </p>
        </div>
        <div>
          <span className="text-muted-foreground text-[10px] uppercase">Half-Day Leave</span>
          <p className="font-semibold text-foreground">{policy.halfDayEligible ? "Allowed" : "Full day only"}</p>
        </div>
        <div className="col-span-2 mt-1">
          <span className="text-muted-foreground text-[10px] uppercase">Expiry Rule</span>
          <p className="font-medium text-foreground">{policy.expiry}</p>
        </div>
        <div className="col-span-2 mt-1">
          <span className="text-muted-foreground text-[10px] uppercase">Eligibility</span>
          <p className="font-medium text-foreground">{policy.eligibility}</p>
        </div>
      </div>
    </div>
  );
}

/* =========================================================================================
 * COMPONENT: LeaveDetailSheetContent
 * ========================================================================================= */
function LeaveDetailSheetContent({
  request,
  isManager,
  isAdmin,
  uid,
  onApprove,
  onReject,
  onDelete,
}: {
  request: LeaveRequest;
  isManager: boolean;
  isAdmin: boolean;
  uid: string;
  onApprove: () => void;
  onReject: () => void;
  onDelete?: () => void;
}) {
  const { data, session, deleteLeave } = useStore();
  const nameOf = useNames();
  const emp = data.employees.find((e) => e.id === request.employeeId);

  const canApprove =
    request.employeeId !== uid &&
    request.employeeId !== session?.employeeId &&
    ((isManager && ["Submitted", "Manager Review", "Pending", "Pending Review"].includes(request.status)) ||
      (isAdmin && ["Submitted", "Manager Review", "HR Review", "Pending", "Pending Review"].includes(request.status)));

  return (
    <div className="space-y-6 pt-4">
      <SheetHeader>
        <div className="flex items-center justify-between">
          <SheetTitle className="text-base font-bold">{request.type} Application</SheetTitle>
          <StatusBadge status={request.status} />
        </div>
      </SheetHeader>

      {/* Employee Header */}
      <div className="flex items-center gap-3 rounded-xl bg-slate-50 p-3 dark:bg-muted/30">
        <EmployeeAvatar id={request.employeeId} name={emp?.name || request.employeeId} size={44} />
        <div>
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="font-semibold text-foreground text-sm">{emp?.name || request.employeeId}</p>
            <span className="inline-flex items-center rounded border border-border bg-background px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">
              {request.employeeId}
            </span>
          </div>
          <p className="text-xs text-muted-foreground">
            {emp?.designation} · {emp?.department}
          </p>
        </div>
      </div>

      {/* Leave Specification Details */}
      <div className="space-y-2 rounded-xl border border-border p-3.5 text-xs">
        <div className="flex justify-between">
          <span className="text-muted-foreground">Duration:</span>
          <span className="font-semibold text-foreground">{request.days} Day(s)</span>
        </div>
        <div className="flex justify-between">
          <span className="text-muted-foreground">Period:</span>
          <span className="font-semibold text-foreground">
            {fmtDate(request.startDate)} to {fmtDate(request.endDate)}
          </span>
        </div>
        {request.halfDay && (
          <div className="flex justify-between">
            <span className="text-muted-foreground">Half-Day Session:</span>
            <span className="font-semibold text-foreground">{request.halfDay}</span>
          </div>
        )}
        {request.reasonCategory && (
          <div className="flex justify-between">
            <span className="text-muted-foreground">Category:</span>
            <span className="font-semibold text-foreground">{request.reasonCategory}</span>
          </div>
        )}
        {request.handoverEmployeeId && (
          <div className="flex justify-between">
            <span className="text-muted-foreground">Handover Delegate:</span>
            <span className="font-semibold text-foreground">{nameOf(request.handoverEmployeeId)}</span>
          </div>
        )}
        {request.emergencyContact && (
          <div className="flex justify-between">
            <span className="text-muted-foreground">Emergency Contact:</span>
            <span className="font-semibold text-foreground">{request.emergencyContact}</span>
          </div>
        )}
        {request.documentNote && (
          <div className="flex justify-between">
            <span className="text-muted-foreground">Medical / Doc Note:</span>
            <span className="font-semibold text-foreground">{request.documentNote}</span>
          </div>
        )}
        <div className="pt-2 border-t border-border">
          <span className="text-muted-foreground block mb-1">Reason for Absence:</span>
          <p className="font-medium text-foreground bg-muted/40 p-2 rounded-md italic">"{request.reason}"</p>
        </div>
      </div>

      {/* Rejection Explanation in Detail Sheet */}
      {request.status === "Rejected" && (() => {
        const rejNote =
          request.decisionNote ||
          request.timeline?.slice().reverse().find((t) => t.stage === "Rejected" && t.note)?.note;
        if (!rejNote) return null;
        return (
          <div className="rounded-xl border border-rose-200 bg-rose-50/80 p-3.5 text-xs dark:bg-rose-950/20 dark:border-rose-900/60">
            <div className="flex items-center justify-between gap-1 text-rose-700 dark:text-rose-400 font-semibold mb-1">
              <span className="flex items-center gap-1.5">
                <XCircle className="h-4 w-4" />
                <span>Rejection Reason / Comment</span>
              </span>
              {request.reviewedBy && (
                <span className="text-[11px] text-rose-600/90 dark:text-rose-400 font-normal">
                  By {request.reviewedBy}
                </span>
              )}
            </div>
            <div className="mt-1 rounded-lg bg-white/90 p-2.5 text-rose-950 dark:bg-rose-950/60 dark:text-rose-100 font-medium italic border border-rose-100">
              "{rejNote}"
            </div>
          </div>
        );
      })()}

      {/* Audit Timeline */}
      <div className="space-y-3">
        <h4 className="text-xs font-semibold text-foreground uppercase tracking-wider">Approval & Audit Trail</h4>
        <Timeline
          items={[...request.timeline].reverse().map((t) => ({
            at: t.at,
            title: t.stage,
            by: nameOf(t.actor),
            note: t.note,
          }))}
        />
      </div>

      {/* Action Buttons */}
      <div className="flex items-center justify-between gap-2 pt-4 border-t border-border">
        {(isAdmin || request.employeeId === uid || (session?.employeeId && request.employeeId === session.employeeId)) && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              if (onDelete) {
                onDelete();
              } else {
                deleteLeave(request.id);
                toast.success("Leave request deleted");
              }
            }}
            className="text-xs text-rose-600 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/40"
          >
            <Trash2 className="mr-1 h-3.5 w-3.5" /> Delete
          </Button>
        )}

        {canApprove && (
          <div className="flex items-center gap-2 ml-auto">
            <Button variant="outline" size="sm" onClick={onReject} className="text-rose-600 border-rose-200">
              Reject
            </Button>
            <Button size="sm" onClick={onApprove} className="bg-emerald-600 hover:bg-emerald-700 text-white">
              Approve Application
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

/* =========================================================================================
 * DIALOG: ApplyLeaveDialog
 * ========================================================================================= */
function ApplyLeaveDialog({
  open,
  defaultType = "Emergency Leave",
  balances,
  onOpenChange,
  onSubmit,
}: {
  open: boolean;
  defaultType?: LeaveType;
  balances: Record<string, number>;
  onOpenChange: (v: boolean) => void;
  onSubmit: (l: Omit<LeaveRequest, "id" | "timeline" | "status">) => Promise<boolean> | void;
}) {
  const { data } = useStore();
  const { uid, isEmployee, inScope } = useScope();

  const defaultTomorrow = useMemo(() => {
    try {
      const istToday = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
      const d = new Date(istToday + "T00:00:00Z");
      d.setUTCDate(d.getUTCDate() + 1);
      return d.toISOString().slice(0, 10);
    } catch {
      const d = new Date(Date.now() + 86400000);
      return d.toISOString().slice(0, 10);
    }
  }, []);

  const [applicant, setApplicant] = useState(uid);
  const [type, setType] = useState<string>(defaultType);
  const [start, setStart] = useState(defaultTomorrow);
  const [end, setEnd] = useState(defaultTomorrow);
  const [isHalfDay, setIsHalfDay] = useState(false);
  const [halfSession, setHalfSession] = useState<"First Half" | "Second Half">("First Half");
  const [category, setCategory] = useState("Personal / Family");
  const [reason, setReason] = useState("");
  const [handover, setHandover] = useState("");
  const [emergencyPhone, setEmergencyPhone] = useState("");
  const [docNote, setDocNote] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setType(defaultType);
      setApplicant(uid);
      if (defaultType === "Week Off") {
        setCategory("Employee Choice Week Off");
        setReason("Preferred weekly off day");
      } else {
        setCategory("Personal / Family");
        setReason("");
      }
    }
  }, [open, defaultType, uid]);

  const applicantEmp = data.employees.find((e) => e.id === applicant);
  const applicantWeekOffPolicy = useMemo(() => getEmployeeWeekOffPolicy(applicantEmp), [applicantEmp]);
  const effectiveBalances = data.leaveBalances[applicant] ?? balances;
  const applicantSummary = useMemo(
    () => computeEmployeeLeaveSummary(applicant, data.leaves, applicantEmp?.joiningDate, effectiveBalances),
    [applicant, data.leaves, applicantEmp?.joiningDate, effectiveBalances]
  );
  const rawDays = Math.max(0, Math.round((new Date(end).getTime() - new Date(start).getTime()) / 86400000) + 1);
  const days = isHalfDay ? 0.5 : rawDays;
  const balance = type === "Comp-Off" ? effectiveBalances["Comp-Off"] : applicantSummary.totalRemaining;
  const isOver = type === "Comp-Off" && balance !== undefined && days > balance;

  const policyCheck = useMemo(
    () =>
      validateLeavePolicyRequest({
        startDate: start,
        days,
        type,
        reasonCategory: category,
        joiningDate: applicantEmp?.joiningDate,
        existingLeaves: data.leaves,
        employeeId: applicant,
        weekOffMode: applicantWeekOffPolicy.mode,
      }),
    [start, days, type, category, applicantEmp?.joiningDate, data.leaves, applicant, applicantWeekOffPolicy.mode]
  );

  const policyBlocked = Boolean(policyCheck.blockingError) && isEmployee;
  const minReasonLen = type === "Week Off" ? 2 : 4;
  const valid = days > 0 && reason.trim().length >= minReasonLen && !isOver && !policyBlocked && !submitting;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg rounded-2xl p-6">
        <DialogHeader>
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Calendar className="h-5 w-5" />
            </div>
            <div>
              <DialogTitle className="text-base font-bold">Apply for Leave</DialogTitle>
              <p className="text-xs text-muted-foreground mt-0.5">
                Submit time-off request with absence coverage, emergency contact, and handover details.
              </p>
            </div>
          </div>
        </DialogHeader>

        <div className="grid grid-cols-2 gap-3 py-2 text-xs">
          {!isEmployee && (
            <div className="col-span-2">
              <Field label="Applicant (Applying On-Behalf-Of)" hint="Admins and managers can submit requests for team members">
                <Sel
                  value={applicant}
                  onChange={setApplicant}
                  options={data.employees
                    .filter((e) => inScope(e.id))
                    .map((e) => ({
                      value: e.id,
                      label: `${e.name} (${e.designation}) · ${e.department}`,
                    }))}
                />
              </Field>
            </div>
          )}

          <div className="col-span-2">
            <Field
              label="Leave Type"
              hint={
                type === "Comp-Off"
                  ? `Comp-Off remaining: ${applicantSummary.compOffRemaining} Day(s) (${applicantSummary.compOffEarned} earned)`
                  : type === "Week Off"
                  ? applicantWeekOffPolicy.mode === "flexible"
                    ? "Auto-Approved immediately under Telecaller / Flexible Week Off choice policy."
                    : `Default paid week off is ${applicantWeekOffPolicy.defaultDay || "Sunday"}. Alternate Week Off requires review.`
                  : `Emergency Leave: ${applicantSummary.availableThisMonth}/1 this month · ${applicantSummary.totalRemaining} remaining (${applicantSummary.leavesEarned} earned, ${applicantSummary.leavesUsed} used)`
              }
            >
              <Sel
                value={type}
                onChange={(v) => {
                  setType(v);
                  if (v === "Week Off") {
                    setCategory("Employee Choice Week Off");
                    if (!reason.trim()) setReason("Preferred weekly off day");
                  }
                }}
                options={LEAVE_TYPES}
              />
            </Field>
          </div>

          <Field label="Start Date">
            <Input type="date" value={start} onChange={(e) => setStart(e.target.value)} className="h-9" />
          </Field>

          <Field
            label="End Date"
            error={
              rawDays <= 0
                ? "End date must be on or after start"
                : isOver
                ? `Exceeds available balance (${days} days)`
                : undefined
            }
          >
            <Input type="date" value={end} onChange={(e) => setEnd(e.target.value)} className="h-9" />
          </Field>

          <div className="col-span-2 flex items-center justify-between rounded-xl bg-slate-50 p-3 dark:bg-muted/30">
            <div className="flex items-center gap-2">
              <Checkbox
                checked={isHalfDay}
                onCheckedChange={(c) => setIsHalfDay(Boolean(c))}
                id="halfDayToggle"
              />
              <label htmlFor="halfDayToggle" className="cursor-pointer font-medium text-foreground">
                Apply for Half-Day only (0.5 day)
              </label>
            </div>
            {isHalfDay && (
              <Sel
                value={halfSession}
                onChange={(v) => setHalfSession(v as "First Half" | "Second Half")}
                options={["First Half", "Second Half"]}
                className="h-8 w-32"
              />
            )}
          </div>

          <Field label="Absence Category">
            <Sel
              value={category}
              onChange={setCategory}
              options={[
                "Personal / Family",
                "Employee Choice Week Off",
                "Accident / Medical Emergency",
                "Bereavement / Demise",
                "Medical Emergency",
                "Planned Vacation",
                "Examination / Studies",
                "Emergency",
                "Other",
              ]}
            />
          </Field>

          <Field label="Work Handover Delegate" hint="Colleague covering pending tasks">
            <Sel
              value={handover}
              onChange={setHandover}
              options={[
                { value: "", label: "— No specific delegate —" },
                ...data.employees
                  .filter((e) => e.id !== applicant)
                  .map((e) => ({ value: e.id, label: `${e.name} (${e.department})` })),
              ]}
            />
          </Field>

          <Field label="Emergency Contact (Phone/Email)" hint="Reachability during leave">
            <Input
              value={emergencyPhone}
              onChange={(e) => setEmergencyPhone(e.target.value)}
              placeholder="+91 98765 43210"
              className="h-9"
            />
          </Field>

          <Field label="Medical / Proof Certificate Note (optional)" hint="Reference number or note">
            <Input
              value={docNote}
              onChange={(e) => setDocNote(e.target.value)}
              placeholder="e.g. Doctor prescription on file"
              className="h-9"
            />
          </Field>

          <div className="col-span-2">
            <Field label="Detailed Reason for Leave" required hint="Provide clear context for supervisory approval">
              <Textarea
                rows={2}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Explain the purpose of your time-off request..."
              />
            </Field>
          </div>

          {(policyCheck.blockingError || policyCheck.warnings.length > 0) && (
            <div className="col-span-2 space-y-1.5">
              {policyCheck.blockingError && (
                <div className="rounded-xl border border-rose-300 bg-rose-50 px-3 py-2 text-[11px] text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
                  <span className="font-semibold">Advance Notice Policy: </span>
                  {policyCheck.blockingError}
                </div>
              )}
              {!policyCheck.blockingError &&
                policyCheck.warnings.map((w, idx) => (
                  <div
                    key={idx}
                    className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
                  >
                    <span className="font-semibold">Policy Notice: </span>
                    {w}
                  </div>
                ))}
            </div>
          )}
        </div>

        <DialogFooter className="gap-2 pt-2 border-t border-border">
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)} disabled={submitting} className="text-xs">
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={!valid}
            onClick={async () => {
              setSubmitting(true);
              try {
                await onSubmit({
                  employeeId: applicant,
                  type: type as LeaveType,
                  startDate: start,
                  endDate: isHalfDay ? start : end,
                  days,
                  halfDay: isHalfDay ? halfSession : undefined,
                  reason: `${category}: ${reason}`,
                  reasonCategory: category,
                  handoverEmployeeId: handover || undefined,
                  emergencyContact: emergencyPhone || undefined,
                  documentNote: docNote || undefined,
                });
              } finally {
                setSubmitting(false);
              }
            }}
            className="text-xs bg-primary hover:bg-primary/90 text-primary-foreground font-semibold"
          >
            {submitting
              ? "Submitting..."
              : type === "Week Off" && applicantWeekOffPolicy.mode === "flexible"
              ? `Apply & Auto-Approve (${days} ${days === 1 ? "Day" : "Days"})`
              : `Submit Application (${days} ${days === 1 ? "Day" : "Days"})`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* =========================================================================================
 * DIALOG: RejectLeaveDialog (Requires explanation for rejection)
 * ========================================================================================= */
function RejectLeaveDialog({
  open,
  request,
  onOpenChange,
  onConfirmReject,
}: {
  open: boolean;
  request: LeaveRequest | null;
  onOpenChange: (open: boolean) => void;
  onConfirmReject: (reason: string) => void;
}) {
  const [reason, setReason] = useState("");
  const { data } = useStore();
  const emp = request ? data.employees.find((e) => e.id === request.employeeId) : null;
  const applicantName = emp?.name || request?.employeeId || "Employee";

  // Reset reason when dialog opens for a new request
  useEffect(() => {
    if (open) {
      setReason("");
    }
  }, [open, request?.id]);

  const quickReasons = [
    "Critical project deadline & pending deliverables",
    "Insufficient team coverage / multiple members on leave",
    "Peak business operational period / client commitments",
    "Notice period policy requirements",
    "Exceeds permissible single-stretch absence quota",
  ];

  const isValid = reason.trim().length >= 3;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md rounded-2xl p-6 z-[100]">
        <DialogHeader>
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-50 text-rose-600 dark:bg-rose-950/40 dark:text-rose-400">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <DialogTitle className="text-base font-bold text-foreground">
                Leave Rejection Reason
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                Provide a reason or comment explaining why this leave is rejected. This reason will show on the employee's leave card.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {request && (
          <div className="rounded-xl border border-rose-100 bg-rose-50/50 p-3 text-xs dark:bg-rose-950/20 dark:border-rose-900/50">
            <p className="font-semibold text-rose-950 dark:text-rose-200">
              {applicantName} ({request.type})
            </p>
            <p className="text-rose-700 dark:text-rose-300 mt-0.5">
              {fmtDate(request.startDate)} {request.startDate !== request.endDate ? `→ ${fmtDate(request.endDate)}` : ""} · {request.days} {request.days === 1 ? "day" : "days"}
            </p>
          </div>
        )}

        <div className="space-y-3 py-1">
          <div>
            <label className="text-xs font-semibold text-foreground block mb-1.5">
              Rejection Comment / Reason <span className="text-rose-500">*</span>
            </label>
            <Textarea
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Type the reason or comment why this leave cannot be granted..."
              className="text-xs"
              autoFocus
            />
            <p className="text-[11px] text-muted-foreground mt-1">
              Minimum 4 characters required. This explanation will be displayed to the employee.
            </p>
          </div>

          <div>
            <p className="text-[11px] font-medium text-muted-foreground mb-1.5 uppercase tracking-wide">
              Quick Explanations:
            </p>
            <div className="flex flex-wrap gap-1.5">
              {quickReasons.map((qr) => (
                <button
                  key={qr}
                  type="button"
                  onClick={() => setReason(qr)}
                  className="rounded-lg border border-border bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-900 dark:bg-muted/40 dark:text-muted-foreground dark:hover:text-foreground text-left"
                >
                  {qr}
                </button>
              ))}
            </div>
          </div>
        </div>

        <DialogFooter className="gap-2 pt-2 border-t border-border">
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)} className="text-xs">
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={!isValid}
            onClick={() => onConfirmReject(reason.trim())}
            className="text-xs bg-rose-600 hover:bg-rose-700 text-white font-semibold"
          >
            Confirm Rejection
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
