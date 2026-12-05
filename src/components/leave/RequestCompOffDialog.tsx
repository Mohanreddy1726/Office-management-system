"use client";

import { useEffect, useMemo, useState } from "react";
import { Award, Calendar } from "lucide-react";
import { useStore } from "@/lib/data/store";
import { Sel, useScope } from "@/components/form-bits";
import { Field } from "@/components/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { CompOffDayType } from "@/lib/data/types";
import { toast } from "sonner";

function getLastOffDayIso(): string {
  try {
    const todayIst = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    const d = new Date(todayIst + "T00:00:00Z");
    const day = d.getUTCDay();
    if (day === 0) return todayIst;
    d.setUTCDate(d.getUTCDate() - day);
    return d.toISOString().slice(0, 10);
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export function RequestCompOffDialog({
  open,
  onOpenChange,
  onSuccess,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onSuccess?: () => void;
}) {
  const { data, requestCompOff } = useStore();
  const { uid, isEmployee, inScope } = useScope();

  const [employeeId, setEmployeeId] = useState(uid);
  const [workedDate, setWorkedDate] = useState(getLastOffDayIso);
  const [days, setDays] = useState<string>("1");
  const [dayType, setDayType] = useState<CompOffDayType>("Sunday / Week Off");
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setEmployeeId(uid);
      setReason("");
    }
  }, [open, uid]);

  const targetEmpId = isEmployee ? uid : employeeId;
  const coBal = data.compOffBalances?.[targetEmpId] ?? {
    total: data.leaveBalances?.[targetEmpId]?.["Comp-Off Earned"] ?? 0,
    used: data.leaveBalances?.[targetEmpId]?.["Comp-Off Used"] ?? 0,
    remaining: data.leaveBalances?.[targetEmpId]?.["Comp-Off"] ?? 0,
  };

  const employeeOptions = useMemo(
    () =>
      data.employees
        .filter((e) => e.status !== "Inactive" && e.status !== "Resigned" && inScope(e.id))
        .map((e) => ({
          value: e.id,
          label: `${e.name} (${e.designation}) · ${e.department}`,
        })),
    [data.employees, inScope]
  );

  const valid = Boolean(targetEmpId && workedDate && reason.trim().length >= 4 && !submitting);

  const handleSubmit = async () => {
    if (!valid) return;
    setSubmitting(true);
    try {
      const res = await requestCompOff({
        employeeId: targetEmpId,
        workedDate,
        days: Number(days) === 0.5 ? 0.5 : 1,
        dayType,
        reason: reason.trim(),
      });
      if (!res.ok) {
        toast.error(res.error || "Failed to submit Comp-Off request");
        return;
      }
      toast.success(`Comp-Off credit (+${days}d) requested for ${workedDate}`);
      onOpenChange(false);
      onSuccess?.();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !submitting && onOpenChange(v)}>
      <DialogContent className="max-w-md rounded-2xl p-6">
        <DialogHeader>
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-purple-500/10 text-purple-600 dark:text-purple-400">
              <Award className="h-5 w-5" />
            </div>
            <div>
              <DialogTitle className="text-base font-bold">Request Comp-Off Credit</DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                Claim compensatory leave credit for working on a Sunday, chosen Week Off, or Public Holiday.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="grid grid-cols-3 gap-2 rounded-xl border border-purple-200/70 bg-purple-50/50 p-2.5 text-center dark:border-purple-900/50 dark:bg-purple-950/20">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Earned</p>
            <p className="text-base font-bold text-purple-700 dark:text-purple-300 tabular-nums">{coBal.total}</p>
          </div>
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Used</p>
            <p className="text-base font-bold text-amber-600 dark:text-amber-400 tabular-nums">{coBal.used}</p>
          </div>
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Available</p>
            <p className="text-base font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">{coBal.remaining}</p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 py-1 text-xs">
          {!isEmployee && employeeOptions.length > 0 && (
            <div className="col-span-2">
              <Field label="Employee">
                <Sel value={employeeId} onChange={setEmployeeId} options={employeeOptions} />
              </Field>
            </div>
          )}

          <Field label="Worked Date" required hint="Off-day / Holiday worked">
            <div className="relative">
              <Input
                type="date"
                value={workedDate}
                onChange={(e) => setWorkedDate(e.target.value)}
                className="h-9 text-xs"
              />
            </div>
          </Field>

          <Field label="Comp-Off Credit">
            <Sel
              value={days}
              onChange={setDays}
              options={[
                { value: "1", label: "1 Full Day (+1.0)" },
                { value: "0.5", label: "Half Day (+0.5)" },
              ]}
            />
          </Field>

          <div className="col-span-2">
            <Field label="Compensational Day Category">
              <Sel
                value={dayType}
                onChange={(v) => setDayType(v as CompOffDayType)}
                options={[
                  "Sunday / Week Off",
                  "Public Holiday",
                  "Compensational Work",
                ]}
              />
            </Field>
          </div>

          <div className="col-span-2">
            <Field label="Work Performed / Approval Reference" required hint="Explain what work was covered on this day">
              <Textarea
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Supported Sunday admission campaign / server deployment with prior lead approval"
                className="text-xs"
              />
            </Field>
          </div>
        </div>

        <DialogFooter className="gap-2 pt-2 border-t border-border">
          <Button variant="outline" size="sm" onClick={() => onOpenChange(false)} disabled={submitting} className="text-xs">
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={!valid}
            onClick={handleSubmit}
            className="gap-1.5 text-xs bg-purple-600 hover:bg-purple-700 text-white font-semibold"
          >
            <Calendar className="h-3.5 w-3.5" />
            {submitting ? "Submitting..." : `Submit Request (+${days}d)`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
