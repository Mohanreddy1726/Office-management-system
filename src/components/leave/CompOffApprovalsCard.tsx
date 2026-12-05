"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Award, Check, CheckCircle2, ChevronRight, X } from "lucide-react";
import { useStore } from "@/lib/data/store";
import { useScope } from "@/components/form-bits";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmployeeAvatar, StatusBadge } from "@/components/shared";
import { fmtDate } from "@/lib/format";
import type { CompOffCreditRequest } from "@/lib/data/types";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";

export function CompOffApprovalsCard({
  scopedIds,
  maxItems = 6,
  title = "Comp-Offs & Approvals",
}: {
  scopedIds?: Set<string>;
  maxItems?: number;
  title?: string;
}) {
  const { data, session, decideCompOff } = useStore();
  const { uid, isManager, isAdmin } = useScope();
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = useState<CompOffCreditRequest | null>(null);
  const [rejectReason, setRejectReason] = useState("");

  const empName = (id: string, fallback?: string) =>
    data.employees.find((e) => e.id === id)?.name || fallback || id;

  const scopedRequests = useMemo(() => {
    const list = (data.compOffRequests || []).filter((r) => {
      if (scopedIds && !scopedIds.has(r.employeeId)) return false;
      return true;
    });
    const pending = list.filter((r) => r.status === "Pending");
    const processed = list.filter((r) => r.status !== "Pending");
    return { list, pending, ordered: [...pending, ...processed].slice(0, maxItems) };
  }, [data.compOffRequests, scopedIds, maxItems]);

  const canActOn = (r: CompOffCreditRequest) => {
    if (r.status !== "Pending") return false;
    if (!isManager && !isAdmin) return false;
    if (session?.role !== "super_admin" && (r.employeeId === uid || r.employeeId === session?.employeeId)) {
      return false;
    }
    return true;
  };

  const handleDecision = async (reqItem: CompOffCreditRequest, decision: "Approved" | "Rejected", note: string) => {
    setBusyId(reqItem.id);
    try {
      const res = await decideCompOff(reqItem.id, decision, note);
      if (!res.ok) {
        toast.error(res.error || `Could not ${decision.toLowerCase()} Comp-Off`);
        return;
      }
      toast.success(
        decision === "Approved"
          ? `Approved +${reqItem.days}d Comp-Off for ${empName(reqItem.employeeId, reqItem.employeeName)}`
          : `Rejected Comp-Off request for ${empName(reqItem.employeeId, reqItem.employeeName)}`
      );
      if (decision === "Rejected") {
        setRejectTarget(null);
        setRejectReason("");
      }
    } finally {
      setBusyId(null);
    }
  };

  return (
    <>
      <Card className="overflow-hidden rounded-2xl border-border shadow-sm">
        <CardHeader className="flex flex-row items-center justify-between space-y-0 border-b border-border/70 bg-muted/20 px-4 py-3">
          <div className="flex items-center gap-2">
            <Award className="h-4 w-4 text-purple-600 dark:text-purple-400" />
            <CardTitle className="text-sm font-semibold">{title}</CardTitle>
            {scopedRequests.pending.length > 0 && (
              <Badge
                variant="outline"
                className="border-purple-500/40 bg-purple-500/10 text-[10px] font-semibold text-purple-700 dark:text-purple-300"
              >
                {scopedRequests.pending.length} pending
              </Badge>
            )}
          </div>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 gap-1 px-2 text-xs text-primary hover:text-primary"
            onClick={() => router.push("/leave?tab=compoff")}
          >
            Manage <ChevronRight className="h-3.5 w-3.5" />
          </Button>
        </CardHeader>

        <CardContent className="max-h-[300px] divide-y divide-border/60 overflow-y-auto p-2 scrollbar-thin">
          {scopedRequests.ordered.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-8 text-center">
              <CheckCircle2 className="mb-1.5 h-8 w-8 text-emerald-500/80" />
              <p className="text-xs font-semibold text-foreground">No Comp-Off Requests Yet</p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                Compensational off-day credit requests submitted by staff will appear here for approval.
              </p>
            </div>
          ) : (
            scopedRequests.ordered.map((r) => {
              const name = empName(r.employeeId, r.employeeName);
              const actionable = canActOn(r);
              return (
                <div
                  key={r.id}
                  className="flex flex-col gap-2 rounded-xl px-2.5 py-2.5 hover:bg-muted/40 transition-colors sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <EmployeeAvatar id={r.employeeId} name={name} size={32} />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="truncate text-xs font-semibold text-foreground">{name}</p>
                        <span className="rounded bg-purple-500/10 px-1.5 py-0.5 text-[10px] font-bold text-purple-700 dark:text-purple-300">
                          +{r.days}d
                        </span>
                        <span className="text-[10px] text-muted-foreground">{r.dayType}</span>
                      </div>
                      <p className="truncate text-[11px] text-muted-foreground">
                        Worked {fmtDate(r.workedDate)} · {r.reason}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5 self-end sm:self-center">
                    {actionable ? (
                      <>
                        <Button
                          size="sm"
                          disabled={busyId === r.id}
                          onClick={() =>
                            handleDecision(
                              r,
                              "Approved",
                              `Approved by ${session?.name || (isManager ? "Manager" : "Admin")}`
                            )
                          }
                          className="h-7 gap-1 bg-emerald-600 px-2.5 text-[11px] font-semibold text-white hover:bg-emerald-700"
                        >
                          <Check className="h-3 w-3" /> Approve
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busyId === r.id}
                          onClick={() => {
                            setRejectTarget(r);
                            setRejectReason("");
                          }}
                          className="h-7 gap-1 border-rose-200 px-2.5 text-[11px] text-rose-600 hover:bg-rose-50 dark:border-rose-900"
                        >
                          <X className="h-3 w-3" /> Reject
                        </Button>
                      </>
                    ) : (
                      <StatusBadge status={r.status} />
                    )}
                  </div>
                </div>
              );
            })
          )}
        </CardContent>
      </Card>

      <Dialog open={Boolean(rejectTarget)} onOpenChange={(v) => !v && setRejectTarget(null)}>
        <DialogContent className="max-w-md rounded-2xl p-6">
          <DialogHeader>
            <DialogTitle className="text-base font-bold">Reject Comp-Off Request</DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              {rejectTarget
                ? `${empName(rejectTarget.employeeId, rejectTarget.employeeName)} · ${fmtDate(rejectTarget.workedDate)} (+${rejectTarget.days}d)`
                : ""}
            </DialogDescription>
          </DialogHeader>
          <Textarea
            rows={3}
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            placeholder="Reason for rejecting this Comp-Off request..."
            className="text-xs"
          />
          <DialogFooter className="gap-2">
            <Button variant="outline" size="sm" onClick={() => setRejectTarget(null)} className="text-xs">
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={rejectReason.trim().length < 3 || Boolean(busyId)}
              onClick={() => rejectTarget && handleDecision(rejectTarget, "Rejected", rejectReason.trim())}
              className="bg-rose-600 text-xs font-semibold text-white hover:bg-rose-700"
            >
              Confirm Reject
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
