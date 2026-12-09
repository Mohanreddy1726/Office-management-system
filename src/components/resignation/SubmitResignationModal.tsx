"use client";

import { useEffect, useMemo, useState } from "react";
import { LogOut, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useStore } from "@/lib/data/store";
import { Sel, useScope } from "@/components/form-bits";
import { Field } from "@/components/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

function getIstTodayIso(): string {
  try {
    return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function addDaysIso(baseIso: string, days: number): string {
  const d = new Date(`${baseIso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return baseIso;
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function SubmitResignationModal({
  open,
  onOpenChange,
  defaultEmployeeId,
  selfService = false,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  defaultEmployeeId?: string;
  selfService?: boolean;
}) {
  const { data, addResignation } = useStore();
  const { uid, isAdmin } = useScope();

  const eligibleEmployees = useMemo(
    () =>
      data.employees.filter(
        (e) => e.status !== "Inactive" && e.status !== "Resigned"
      ),
    [data.employees]
  );

  const lockToSelf = selfService || !isAdmin;
  const todayIso = useMemo(() => getIstTodayIso(), []);
  const [emp, setEmp] = useState(defaultEmployeeId || uid || "");
  const [resignDate, setResignDate] = useState(todayIso);
  const [lastDay, setLastDay] = useState(() => addDaysIso(todayIso, 30));
  const [category, setCategory] = useState("Career Growth");
  const [reason, setReason] = useState("");
  const [handoverLead, setHandoverLead] = useState("");
  const [personalEmail, setPersonalEmail] = useState("");
  const [personalPhone, setPersonalPhone] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    const targetId = lockToSelf
      ? defaultEmployeeId || uid || ""
      : defaultEmployeeId || eligibleEmployees[0]?.id || "";
    const targetEmp = data.employees.find((e) => e.id === targetId);
    setEmp(targetId);
    setResignDate(todayIso);
    setLastDay(addDaysIso(todayIso, 30));
    setCategory("Career Growth");
    setReason("");
    setHandoverLead("");
    setPersonalEmail(targetEmp?.personalEmail || "");
    setPersonalPhone(targetEmp?.phone || "");
  }, [open, lockToSelf, defaultEmployeeId, uid, todayIso, eligibleEmployees, data.employees]);

  const noticeDays = Math.max(
    1,
    Math.round((new Date(lastDay).getTime() - new Date(resignDate).getTime()) / 86400000) || 1
  );
  const selectedEmp = data.employees.find((e) => e.id === emp);
  const valid = Boolean(emp) && reason.trim().length >= 5 && Boolean(resignDate) && Boolean(lastDay) && !submitting;

  const handleSubmit = async () => {
    if (!valid) return;
    setSubmitting(true);
    try {
      const res = await addResignation({
        employeeId: emp,
        resignationDate: resignDate,
        lastWorkingDay: lastDay,
        noticeDays,
        reason: `${category}: ${reason.trim()}`,
        reasonCategory: category,
        handoverColleagueId: handoverLead || undefined,
        personalEmail: personalEmail.trim() || undefined,
        personalPhone: personalPhone.trim() || undefined,
        comments: reason.trim(),
      });
      if (!res.ok) {
        toast.error(res.error || "Could not submit resignation request");
        return;
      }
      toast.success("Resignation request submitted to HR for review", {
        description: "Once approved by HR, your verified Experience Letter will appear in Documents.",
      });
      onOpenChange(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !submitting && onOpenChange(v)}>
      <DialogContent className="max-w-xl rounded-2xl p-6 max-h-[92vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-500/10 text-rose-600">
              <LogOut className="h-5 w-5" />
            </div>
            <div>
              <DialogTitle className="text-base font-bold text-rose-600 dark:text-rose-400">
                Submit Resignation &amp; Exit Request
              </DialogTitle>
              <p className="text-xs text-muted-foreground mt-0.5">
                Sent to HR for approval. Once approved, an HR-verified Experience Letter is generated in Documents.
              </p>
            </div>
          </div>
        </DialogHeader>

        <div className="grid grid-cols-2 gap-3 py-2 text-xs">
          {lockToSelf ? (
            <div className="col-span-2 rounded-xl border border-border bg-muted/30 px-3 py-2.5">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                Submitting Employee
              </p>
              <p className="text-sm font-semibold text-foreground mt-0.5">
                {selectedEmp ? `${selectedEmp.name} (${selectedEmp.id})` : emp}
              </p>
              {selectedEmp && (
                <p className="text-[11px] text-muted-foreground">
                  {selectedEmp.designation} · {selectedEmp.department} · {selectedEmp.branch}
                </p>
              )}
            </div>
          ) : (
            <div className="col-span-2">
              <Field label="Employee Submitting Separation" required>
                <Sel
                  value={emp}
                  onChange={setEmp}
                  placeholder="Choose employee..."
                  options={eligibleEmployees.map((e) => ({
                    value: e.id,
                    label: `${e.name} (${e.designation}) · ${e.department} · ${e.branch}`,
                  }))}
                />
              </Field>
            </div>
          )}

          <Field label="Formal Resignation Date" required>
            <Input
              type="date"
              value={resignDate}
              onChange={(e) => setResignDate(e.target.value)}
              className="h-9"
            />
          </Field>

          <Field
            label="Requested Last Working Day"
            required
            hint={`Notice duration: ${noticeDays} day(s)`}
          >
            <Input
              type="date"
              value={lastDay}
              min={resignDate}
              onChange={(e) => setLastDay(e.target.value)}
              className="h-9"
            />
          </Field>

          <Field label="Primary Reason Category">
            <Sel
              value={category}
              onChange={setCategory}
              options={[
                "Career Growth",
                "Better Compensation",
                "Higher Education",
                "Relocation",
                "Personal / Family",
                "Health Reasons",
                "Work-Life Balance",
                "Other",
              ]}
            />
          </Field>

          <Field label="Assigned Handover Lead" hint="Colleague taking over duties">
            <Sel
              value={handoverLead}
              onChange={setHandoverLead}
              placeholder="Optional colleague..."
              options={data.employees
                .filter((e) => e.id !== emp && e.status !== "Inactive" && e.status !== "Resigned")
                .map((e) => ({
                  value: e.id,
                  label: `${e.name} (${e.department})`,
                }))}
            />
          </Field>

          <div className="col-span-2">
            <Field label="Detailed Reason & Feedback" required hint="Minimum 5 characters · Reviewed by HR">
              <Textarea
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Provide details regarding your decision to resign and handover notes..."
              />
            </Field>
          </div>

          <Field label="Personal Email (Post-exit contact)">
            <Input
              type="email"
              value={personalEmail}
              onChange={(e) => setPersonalEmail(e.target.value)}
              placeholder="personal@gmail.com"
              className="h-9"
            />
          </Field>

          <Field label="Personal Phone">
            <Input
              value={personalPhone}
              onChange={(e) => setPersonalPhone(e.target.value)}
              placeholder="+91 98765 43210"
              className="h-9"
            />
          </Field>
        </div>

        <DialogFooter className="gap-2 pt-2 border-t border-border">
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)} disabled={submitting} className="text-xs">
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={!valid}
            onClick={handleSubmit}
            className="text-xs bg-rose-600 hover:bg-rose-700 text-white font-semibold gap-1.5"
          >
            {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Submit Resignation Request
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
