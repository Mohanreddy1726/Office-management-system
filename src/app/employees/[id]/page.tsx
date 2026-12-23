"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useStore } from "@/lib/data/store";
import {
  PageHeader,
  EmptyState,
  StatusBadge,
  TabsShell,
  EmployeeAvatar,
  Field,
  Timeline,
} from "@/components/shared";
import { Stat, Person, useScope, Sel } from "@/components/form-bits";
import { fmtDate, inr, tenure, attColor } from "@/lib/format";
import { payslipFor } from "@/lib/payroll";
import { DEPARTMENTS } from "@/lib/data/seed";
import { getEmployeeWeekOffPolicy } from "@/lib/policies";
import { BRANCHES } from "@/lib/data/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { ArrowLeft, Mail, Phone, MapPin, Pencil, GraduationCap, Briefcase, Landmark, ShieldCheck, User, AlertTriangle, Loader2, Trash2, LogOut } from "lucide-react";
import type { Employee, EmploymentStatus } from "@/lib/data/types";
import { AppShell } from "@/components/shell";
import { DeleteEmployeeDialog } from "@/components/employees/DeleteEmployeeDialog";
import { AvatarUploadField } from "@/components/employees/AvatarUploadField";
import { SubmitResignationModal } from "@/components/resignation/SubmitResignationModal";

export default function EmployeeDetailPage() {
  const params = useParams();
  const router = useRouter();
  const id = params?.id as string;
  const { data, session, attendanceSynced, updateEmployee, setAttendanceRecords, refreshEmployees } = useStore();
  const { isAdmin, isManager, isEmployee, uid, inScope } = useScope();
  const isSuperAdmin = session?.role === "super_admin";
  const [tab, setTab] = useState("overview");
  const [edit, setEdit] = useState(false);
  const [resignOpen, setResignOpen] = useState(false);
  const [deleteEmp, setDeleteEmp] = useState<Employee | null>(null);
  const [isResending, setIsResending] = useState(false);

  useEffect(() => {
    if (attendanceSynced) return;
    fetch("/api/attendance?all=true", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((resData) => {
        if (resData?.success && Array.isArray(resData.records)) {
          setAttendanceRecords(resData.records);
        }
      })
      .catch((err) => console.warn("Failed to load attendance in employee profile:", err));
  }, [attendanceSynced, setAttendanceRecords]);

  const e = data.employees.find((x) => x.id === id);

  const handleResendVerification = async () => {
    if (!e || isResending) return;
    setIsResending(true);
    try {
      const res = await fetch("/api/employees/resend-verification", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-user-role": session?.role || (isAdmin ? "super_admin" : "employee"),
        },
        body: JSON.stringify({
          employeeId: e.id,
          name: e.name,
          email: e.personalEmail || e.workEmail,
          personalEmail: e.personalEmail,
          workEmail: e.workEmail,
        }),
      });
      const resData = await res.json();
      if (!res.ok) {
        toast.error(resData.error || "Failed to resend verification link");
      } else {
        toast.success(`Verification email sent to ${resData.recipient || e.personalEmail || e.workEmail}`, {
          description: "Employee can now click the link to verify and receive login credentials.",
        });
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to resend verification link");
    } finally {
      setIsResending(false);
    }
  };

  if (!e) {
    return (
      <AppShell>
        <EmptyState
          title="Employee not found"
          action={
            <Link href="/employees" className="text-primary underline">
              Back to employees
            </Link>
          }
        />
      </AppShell>
    );
  }

  if (isEmployee && e.id !== uid) {
    return (
      <AppShell>
        <EmptyState title="You can only view your own profile" />
      </AppShell>
    );
  }

  if (isManager && !inScope(e.id)) {
    return (
      <AppShell>
        <EmptyState title="Access Denied: You can only view employees in your team." />
      </AppShell>
    );
  }

  const canSensitive = isAdmin || e.id === uid;
  const att = data.attendance
    .filter((a) => a.employeeId === e.id)
    .sort((a, b) => b.date.localeCompare(a.date));
  const leaves = data.leaves.filter((l) => l.employeeId === e.id);
  const docs = data.documents.filter((d) => d.ownerId === e.id);
  const assets = data.assets.filter((a) => a.assignedTo === e.id);
  const goals = data.goals.filter((g) => g.employeeId === e.id);
  const reviews = data.reviews.filter((r) => r.employeeId === e.id);
  const reports = data.employees.filter((x) => x.managerId === e.id);
  const slip = payslipFor(e, data.salaryStructures);
  const history = data.audit.filter(
    (a) => (a.record && a.record.includes(e.name)) || (a.record && a.record.includes(e.id))
  );

  const tabs = [
    { key: "overview", label: "Overview" },
    { key: "job", label: "Job" },
    { key: "attendance", label: "Attendance" },
    { key: "leave", label: "Leave" },
    { key: "payroll", label: "Payroll", hidden: !canSensitive },
    { key: "documents", label: "Documents" },
    { key: "assets", label: "Assets" },
    { key: "performance", label: "Performance" },
    { key: "team", label: "Team" },
    { key: "history", label: "History", hidden: !isAdmin },
  ];

  return (
    <AppShell>
      <div>
        <Link
          href={isEmployee ? "/dashboard" : "/employees"}
          className="mb-3 inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Back
        </Link>
        <div className="mb-5 flex flex-wrap items-center gap-4 rounded-xl border border-border bg-card p-5 shadow-sm">
          <EmployeeAvatar id={e.id} name={e.name} size={64} />
          <div className="min-w-0 flex-1">
            <PageHeader
              title={e.name}
              description={`${e.designation} · ${e.department} · ${e.branch}`}
              actions={
                <div className="flex flex-wrap items-center gap-2">
                  {(e.id === uid || isAdmin) && e.status !== "Resigned" && e.status !== "Inactive" && e.status !== "On Notice" && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="gap-1.5 text-xs border-rose-200 bg-rose-50/80 text-rose-700 hover:bg-rose-100 font-medium"
                      onClick={() => setResignOpen(true)}
                    >
                      <LogOut className="h-3.5 w-3.5" /> Submit Resignation
                    </Button>
                  )}
                  {isAdmin && (
                    <>
                      {e.status === "Pending Verification" && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="gap-1.5 text-xs border-amber-300 bg-amber-50/80 text-amber-900 hover:bg-amber-100 font-medium"
                          onClick={handleResendVerification}
                          disabled={isResending}
                        >
                          {isResending ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-700" />
                          ) : (
                            <Mail className="h-3.5 w-3.5 text-amber-700" />
                          )}
                          <span>Resend Verification Link</span>
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="outline"
                        className="gap-1.5 text-xs"
                        onClick={() => setEdit(true)}
                      >
                        <Pencil className="h-3.5 w-3.5" /> Edit Profile
                      </Button>
                      {isSuperAdmin && (
                        <Button
                          size="sm"
                          variant="outline"
                          className="gap-1.5 text-xs border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 hover:text-rose-800 font-medium"
                          onClick={() => setDeleteEmp(e)}
                        >
                          <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                          <span>Delete Employee</span>
                        </Button>
                      )}
                    </>
                  )}
                </div>
              }
            />
            <div className="-mt-3 flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
              <span className="inline-flex items-center rounded-md border border-border bg-muted/60 px-2 py-0.5 font-mono text-[11px] font-semibold text-foreground">
                {e.id}
              </span>
              <span className="flex items-center gap-1">
                <Mail className="h-3.5 w-3.5" />
                {e.workEmail}
              </span>
              {e.phone && (
                <span className="flex items-center gap-1">
                  <Phone className="h-3.5 w-3.5" />
                  {e.phone}
                </span>
              )}
              <span className="flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5" />
                {e.branch}
              </span>
              <StatusBadge status={e.status} />
            </div>
          </div>
        </div>

        {e.status === "Pending Verification" && (
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50/90 p-4 text-amber-900 shadow-sm">
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-200/80 text-amber-800">
                <AlertTriangle className="h-5 w-5" />
              </span>
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-amber-900">Pending Email Verification</p>
                <p className="mt-0.5 text-xs text-amber-800">
                  Verification link has been sent to <strong>{e.personalEmail || e.workEmail}</strong>. System login credentials will be automatically dispatched to this inbox upon confirmation.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {isAdmin && (
                <Button
                  type="button"
                  size="sm"
                  onClick={handleResendVerification}
                  disabled={isResending}
                  className="gap-1.5 border border-amber-400 bg-amber-600 text-xs font-semibold text-white hover:bg-amber-700 shadow-sm"
                >
                  {isResending ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-white" />
                  ) : (
                    <Mail className="h-3.5 w-3.5 text-white" />
                  )}
                  <span>Resend Verification Link</span>
                </Button>
              )}
              <span className="rounded-full bg-amber-200 px-3 py-1 text-xs font-semibold text-amber-900">
                Awaiting Verification
              </span>
            </div>
          </div>
        )}

        <TabsShell tabs={tabs} active={tab} onChange={setTab}>
          {tab === "overview" && (
            <div className="space-y-4">
              <Card>
                <div className="mb-3 flex items-center gap-2 border-b border-border/60 pb-2">
                  <User className="h-4 w-4 text-primary" />
                  <h4 className="font-semibold text-sm text-foreground">Personal & Identity Information</h4>
                </div>
                <Grid>
                  <Stat label="Employee ID" value={e.id} />
                  <Stat label="Joined" value={fmtDate(e.joiningDate)} />
                  <Stat label="Tenure" value={tenure(e.joiningDate)} />
                  <Stat label="Manager" value={<Person id={e.managerId} />} />
                  <Stat
                    label="Date of birth"
                    value={canSensitive ? fmtDate(e.dob) : "Restricted"}
                  />
                  <Stat label="Gender" value={e.gender || "—"} />
                  <Stat label="Blood Group" value={e.bloodGroup || "—"} />
                  <Stat label="Marital Status" value={e.maritalStatus || "—"} />
                  <Stat
                    label="Personal email"
                    value={canSensitive ? e.personalEmail || "—" : "Restricted"}
                  />
                  <Stat
                    label="Emergency contact"
                    value={canSensitive ? e.emergencyContact || "—" : "Restricted"}
                  />
                  <Stat label="PAN Card" value={canSensitive ? e.pan || "—" : "Restricted"} />
                  <Stat label="Aadhaar Card Number" value={canSensitive ? (e.aadhaarNumber ? (e.aadhaarNumber.length === 12 ? `${e.aadhaarNumber.slice(0, 4)} ${e.aadhaarNumber.slice(4, 8)} ${e.aadhaarNumber.slice(8)}` : e.aadhaarNumber) : (e.aadharLast4 ? `•••• •••• ${e.aadharLast4}` : "—")) : "Restricted"} />
                  <div className="col-span-2 md:col-span-4">
                    <Stat
                      label="Residential Address"
                      value={canSensitive ? e.address || "—" : "Restricted"}
                    />
                  </div>
                </Grid>
              </Card>

              {/* Education & Qualifications */}
              <Card>
                <div className="mb-3 flex items-center gap-2 border-b border-border/60 pb-2">
                  <GraduationCap className="h-4 w-4 text-primary" />
                  <h4 className="font-semibold text-sm text-foreground">Education & Academic Qualifications</h4>
                </div>
                <Grid>
                  <Stat label="Highest Qualification" value={e.qualification || "—"} />
                  <Stat label="University / Institute" value={e.institution || "—"} />
                  <Stat label="Graduation Year" value={e.graduationYear ? String(e.graduationYear) : "—"} />
                  <Stat label="Final Grade / CGPA" value={e.grade || "—"} />
                </Grid>
              </Card>

              {/* Prior Experience & Skills */}
              <Card>
                <div className="mb-3 flex items-center gap-2 border-b border-border/60 pb-2">
                  <Briefcase className="h-4 w-4 text-primary" />
                  <h4 className="font-semibold text-sm text-foreground">Prior Work Experience & Core Expertise</h4>
                </div>
                <Grid>
                  <Stat label="Total Experience" value={e.experienceYears !== undefined ? `${e.experienceYears} Years` : "—"} />
                  <Stat label="Previous Organization" value={e.previousCompany || "—"} />
                  <Stat label="Previous Designation" value={e.previousDesignation || "—"} />
                  <div className="col-span-2 md:col-span-4">
                    <Stat label="Core Skills & Domain Expertise" value={e.skills || "—"} />
                  </div>
                </Grid>
              </Card>
            </div>
          )}

          {tab === "job" && (
            <Card>
              <Grid>
                <Stat label="Designation" value={e.designation} />
                <Stat label="Department" value={e.department} />
                <Stat label="Branch" value={e.branch} />
                <Stat label="Employment type" value={e.employmentType || "—"} />
                <Stat label="Probation" value={e.probationMonths ? `${e.probationMonths} months` : "None (Confirmed)"} />
                <Stat label="Status" value={<StatusBadge status={e.status} />} />
                <Stat
                  label="Shift"
                  value={(() => {
                    const s = data.shifts.find((sh) => sh.id === "SH-GEN") || data.shifts[0];
                    return s ? `${s.name} (${s.start} - ${s.end})` : "General";
                  })()}
                />
              </Grid>
            </Card>
          )}

          {tab === "attendance" && (
            <Card>
              <div className="grid grid-cols-7 gap-1.5 sm:grid-cols-10 lg:grid-cols-[repeat(16,minmax(0,1fr))]">
                {att
                  .slice(0, 32)
                  .reverse()
                  .map((a) => (
                    <div
                      key={a.id}
                      title={`${a.date} · ${a.status}`}
                      className={`flex h-12 flex-col items-center justify-center rounded border text-[10px] ${attColor(
                        a.status
                      )}`}
                    >
                      <span className="font-semibold">{a.date.slice(8)}</span>
                      <span>{a.checkIn ?? "—"}</span>
                    </div>
                  ))}
              </div>
              <p className="mt-3 text-xs text-muted-foreground">
                Present {att.filter((a) => a.status === "Present").length} · Late{" "}
                {att.filter((a) => a.status === "Late").length} · Absent{" "}
                {att.filter((a) => a.status === "Absent").length} · Leave{" "}
                {att.filter((a) => a.status === "Leave").length}
              </p>
            </Card>
          )}

          {tab === "leave" && (
            <Card>
              <div className="mb-4 flex flex-wrap gap-3">
                {Object.entries(data.leaveBalances[e.id] ?? {}).map(([t, v]) => (
                  <div key={t} className="rounded-md border border-border px-3 py-2 text-xs">
                    <p className="text-muted-foreground">{t}</p>
                    <p className="text-lg font-semibold">{v}</p>
                  </div>
                ))}
              </div>
              <List
                items={leaves.map((l) => {
                  const rejReason =
                    l.decisionNote ||
                    l.timeline?.slice().reverse().find((t: any) => t.stage === "Rejected" && t.note)?.note;
                  return {
                    k: l.id,
                    left: `${l.type} · ${l.days} day(s)`,
                    sub: `${fmtDate(l.startDate)} → ${fmtDate(l.endDate)}${
                      l.status === "Rejected" && rejReason ? ` · Rejection Comment: "${rejReason}"` : ""
                    }`,
                    right: <StatusBadge status={l.status} />,
                  };
                })}
                empty="No leave requests"
              />
            </Card>
          )}

          {tab === "payroll" && (
            <div className="space-y-4">
              <Card>
                <div className="mb-3 flex items-center justify-between border-b border-border/60 pb-2">
                  <h4 className="font-semibold text-sm text-foreground">Compensation Breakdown</h4>
                  <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                    100% Basic · Zero Allowances &amp; Deductions
                  </span>
                </div>
                <Grid>
                  <Stat label="Annual Salary" value={inr(e.annualCTC)} />
                  <Stat label="Monthly Basic Pay" value={inr(slip.basic)} />
                  <Stat label="Net Take-Home" value={inr(slip.net)} />
                  <Stat label="Allowances (HRA / Special)" value="₹0 (None)" />
                  <Stat label="Provident Fund / ESI" value="₹0 (None)" />
                  <Stat label="Professional Tax / TDS" value="₹0 (None)" />
                </Grid>
              </Card>

              <Card>
                <div className="mb-3 flex items-center gap-2 border-b border-border/60 pb-2">
                  <Landmark className="h-4 w-4 text-primary" />
                  <h4 className="font-semibold text-sm text-foreground">Beneficiary Banking Details</h4>
                </div>
                <Grid>
                  <Stat label="Bank Name" value={e.bankName || "—"} />
                  <Stat
                    label="Account Number"
                    value={
                      e.accountNumber
                        ? `•••• •••• ${e.accountNumber.slice(-4)}`
                        : e.bankLast4
                        ? `•••• •••• ${e.bankLast4}`
                        : "—"
                    }
                  />
                  <Stat label="IFSC Code" value={e.ifscCode || "—"} />
                  <Stat label="Payment Method" value={e.paymentMethod || "—"} />
                </Grid>
              </Card>
            </div>
          )}

          {tab === "documents" && (
            <Card>
              <List
                items={docs.map((d) => ({
                  k: d.id,
                  left: d.name,
                  sub: `${d.category} · ${d.size}${
                    d.expiresAt ? ` · expires ${fmtDate(d.expiresAt)}` : ""
                  }`,
                  right: <StatusBadge status={d.status} />,
                }))}
                empty="No documents on file"
              />
            </Card>
          )}

          {tab === "assets" && (
            <Card>
              <List
                items={assets.map((a) => ({
                  k: a.id,
                  left: a.name,
                  sub: `${a.id} · ${a.serial}`,
                  right: <StatusBadge status={a.condition} />,
                }))}
                empty="No assets issued"
              />
            </Card>
          )}

          {tab === "performance" && (
            <Card>
              <div className="space-y-3">
                {goals.map((g) => (
                  <div key={g.id} className="text-xs">
                    <div className="mb-1 flex justify-between">
                      <span className="font-medium">{g.title}</span>
                      <StatusBadge status={g.status} />
                    </div>
                    <Progress value={g.progress} className="h-1.5" />
                  </div>
                ))}
              </div>
              {!goals.length && <p className="text-xs text-muted-foreground">No goals set.</p>}
              <div className="mt-4">
                <List
                  items={reviews.map((r) => ({
                    k: r.id,
                    left:
                      data.reviewCycles.find((c) => c.id === r.cycleId)?.name ?? r.cycleId,
                    sub: r.strengths ?? "",
                    right: <StatusBadge status={r.stage} />,
                  }))}
                  empty="No reviews"
                />
              </div>
            </Card>
          )}

          {tab === "team" && (
            <Card>
              <p className="mb-2 text-xs text-muted-foreground">Reports to</p>
              <Person id={e.managerId} />
              <p className="mb-2 mt-4 text-xs text-muted-foreground">
                Direct reports ({reports.length})
              </p>
              <div className="flex flex-wrap gap-3">
                {reports.map((r) => (
                  <Link
                    key={r.id}
                    href={`/employees/${r.id}`}
                    className="hover:opacity-80"
                  >
                    <Person id={r.id} />
                  </Link>
                ))}
              </div>
            </Card>
          )}

          {tab === "history" && (
            <Card>
              <Timeline
                items={history.map((h) => ({
                  at: h.timestamp,
                  title: h.action,
                  by: h.user,
                  note: h.record,
                }))}
              />
            </Card>
          )}
        </TabsShell>

        {edit && (
          <EditDialog
            e={e}
            onClose={() => setEdit(false)}
            onSave={async (patch) => {
              try {
                const res = await fetch("/api/employees", {
                  method: "PATCH",
                  headers: {
                    "Content-Type": "application/json",
                    ...(session ? { "x-user-role": session.role, "x-user-id": session.userId } : {}),
                  },
                  body: JSON.stringify({ employeeId: e.id, patch }),
                });
                const resData = await res.json().catch(() => null);
                if (!res.ok || !resData?.success) {
                  toast.error(resData?.error || "Failed to save employee profile to database");
                  return false;
                }
                updateEmployee(e.id, patch, "Profile edited");
                await refreshEmployees();
                setEdit(false);
                toast.success("Profile updated");
                return true;
              } catch (err: any) {
                toast.error(err?.message || "Network error saving profile");
                return false;
              }
            }}
          />
        )}

        <DeleteEmployeeDialog
          emp={deleteEmp}
          open={Boolean(deleteEmp)}
          onOpenChange={(open) => !open && setDeleteEmp(null)}
          onDeleted={() => {
            setDeleteEmp(null);
            router.push("/employees");
          }}
        />

        <SubmitResignationModal
          open={resignOpen}
          onOpenChange={setResignOpen}
          defaultEmployeeId={e.id}
          selfService={!isAdmin}
        />
      </div>
    </AppShell>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  return <div className="rounded-xl border border-border bg-card p-5 shadow-sm">{children}</div>;
}

function Grid({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-2 gap-4 md:grid-cols-4">{children}</div>;
}

function List({
  items,
  empty,
}: {
  items: { k: string; left: string; sub: string; right: React.ReactNode }[];
  empty: string;
}) {
  if (!items.length) return <p className="text-xs text-muted-foreground">{empty}</p>;
  return (
    <div className="divide-y divide-border">
      {items.map((i) => (
        <div key={i.k} className="flex items-center justify-between py-2.5 text-sm">
          <div>
            <p className="font-medium text-foreground">{i.left}</p>
            <p className="text-[11px] text-muted-foreground">{i.sub}</p>
          </div>
          {i.right}
        </div>
      ))}
    </div>
  );
}

function EditDialog({
  e,
  onClose,
  onSave,
}: {
  e: Employee;
  onClose: () => void;
  onSave: (p: Partial<Employee>) => Promise<boolean>;
}) {
  const { data } = useStore();
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState<"personal" | "job" | "edu" | "bank">("personal");
  const [avatarUrl, setAvatarUrl] = useState(e.avatarUrl || "");
  const [dob, setDob] = useState(e.dob || "");
  const [gender, setGender] = useState(e.gender || "");
  const [bloodGroup, setBloodGroup] = useState(e.bloodGroup || "");
  const [maritalStatus, setMaritalStatus] = useState(e.maritalStatus || "");
  const [personalEmail, setPersonalEmail] = useState(e.personalEmail || "");
  const [emergencyContact, setEmergencyContact] = useState(e.emergencyContact || "");
  const [address, setAddress] = useState(e.address || "");
  const [pan, setPan] = useState(e.pan || "");
  const [aadhaarNumber, setAadhaarNumber] = useState(e.aadhaarNumber || "");

  const [designation, setDesignation] = useState(e.designation);
  const [department, setDepartment] = useState(e.department);
  const [branch, setBranch] = useState<string>(e.branch || "");
  const [employmentType, setEmploymentType] = useState<string>(e.employmentType || "Full-time");
  const [joiningDate, setJoiningDate] = useState(e.joiningDate || "");
  const [phone, setPhone] = useState(e.phone);
  const [status, setStatus] = useState<string>(e.status);
  const [managerId, setManagerId] = useState<string>(e.managerId || "");
  const [weekOffType, setWeekOffType] = useState<"auto" | "fixed" | "flexible">(e.weekOffType || "auto");
  const [weekOffDay, setWeekOffDay] = useState<string>(e.weekOffDay || "Sunday");

  const [qualification, setQualification] = useState(e.qualification || "");
  const [institution, setInstitution] = useState(e.institution || "");
  const [graduationYear, setGraduationYear] = useState(e.graduationYear ? String(e.graduationYear) : "");
  const [grade, setGrade] = useState(e.grade || "");
  const [experienceYears, setExperienceYears] = useState(e.experienceYears !== undefined ? String(e.experienceYears) : "");
  const [previousCompany, setPreviousCompany] = useState(e.previousCompany || "");
  const [previousDesignation, setPreviousDesignation] = useState(e.previousDesignation || "");
  const [skills, setSkills] = useState(e.skills || "");

  const [annualCTC, setAnnualCTC] = useState(e.annualCTC ? String(e.annualCTC) : "");
  const [bankName, setBankName] = useState(e.bankName || "");
  const [accountNumber, setAccountNumber] = useState(e.accountNumber || "");
  const [ifscCode, setIfscCode] = useState(e.ifscCode || "");
  const [paymentMethod, setPaymentMethod] = useState(e.paymentMethod || "");

  const managerOptions = data.employees.filter((emp) => {
    if (emp.id === e.id) return false;
    const isLeadershipRole = emp.role === "manager" || emp.role === "hr_admin" || emp.role === "super_admin";
    const titleOrDept = `${emp.designation || ""} ${emp.department || ""}`;
    const hasLeadershipTitle = /\b(lead|manager|director|head|hr|human resources|admin|chief|vp|supervisor)\b/i.test(titleOrDept);
    return isLeadershipRole || hasLeadershipTitle;
  });

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Edit Profile: {e.name}</DialogTitle>
        </DialogHeader>

        <div className="grid grid-cols-2 gap-1.5 rounded-lg bg-muted/40 p-1 sm:grid-cols-4">
          {[
            { k: "personal" as const, l: "1. Personal" },
            { k: "job" as const, l: "2. Job & Manager" },
            { k: "edu" as const, l: "3. Edu & Exp" },
            { k: "bank" as const, l: "4. Salary & Bank" },
          ].map((t) => (
            <button
              key={t.k}
              type="button"
              onClick={() => setTab(t.k)}
              className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition ${
                tab === t.k ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {t.l}
            </button>
          ))}
        </div>

        {tab === "personal" && (
          <div className="space-y-3">
            <AvatarUploadField
              value={avatarUrl}
              onChange={setAvatarUrl}
              name={e.name}
              employeeId={e.id}
              disabled={saving}
            />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Date of Birth">
              <Input type="date" value={dob} onChange={(x) => setDob(x.target.value)} />
            </Field>
            <Field label="Gender">
              <Sel value={gender} onChange={setGender} placeholder="Select gender" options={["Male", "Female", "Other", "Prefer not to say"]} />
            </Field>
            <Field label="Blood Group">
              <Sel value={bloodGroup} onChange={setBloodGroup} placeholder="Select blood group" options={["A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-"]} />
            </Field>
            <Field label="Marital Status">
              <Sel value={maritalStatus} onChange={setMaritalStatus} placeholder="Select status" options={["Single", "Married", "Other"]} />
            </Field>
            <Field label="Personal Email">
              <Input type="email" value={personalEmail} onChange={(x) => setPersonalEmail(x.target.value)} placeholder="name@gmail.com" />
            </Field>
            <Field label="Emergency Contact">
              <Input value={emergencyContact} onChange={(x) => setEmergencyContact(x.target.value)} placeholder="Name & phone number" />
            </Field>
            <Field label="PAN Card">
              <Input value={pan} onChange={(x) => setPan(x.target.value.toUpperCase())} placeholder="ABCDE1234F" className="font-mono uppercase" maxLength={10} />
            </Field>
            <Field label="Aadhaar Number (12 Digits)">
              <Input value={aadhaarNumber} onChange={(x) => setAadhaarNumber(x.target.value.replace(/\D/g, "").slice(0, 12))} placeholder="12 digits" className="font-mono" maxLength={12} />
            </Field>
            <div className="sm:col-span-2">
              <Field label="Residential Address">
                <Input value={address} onChange={(x) => setAddress(x.target.value)} placeholder="Current residential address" />
              </Field>
            </div>
            </div>
          </div>
        )}

        {tab === "job" && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Designation">
              <Input value={designation} onChange={(x) => setDesignation(x.target.value)} placeholder="e.g. UI/UX Designer" />
            </Field>
            <Field label="Department">
              <Sel value={department} onChange={setDepartment} options={DEPARTMENTS} />
            </Field>
            <Field label="Paid Week Off Policy">
              <div className="space-y-1.5">
                <Sel
                  value={weekOffType}
                  onChange={(v) => setWeekOffType(v as "auto" | "fixed" | "flexible")}
                  options={[
                    { value: "auto", label: getEmployeeWeekOffPolicy({ department, designation }).mode === "flexible" ? "Auto: Flexible (Telecaller)" : "Auto: Sunday Paid Off" },
                    { value: "fixed", label: "Fixed Weekday Off" },
                    { value: "flexible", label: "Flexible Employee Choice (Auto-Approved)" },
                  ]}
                />
                {(weekOffType === "fixed" ||
                  (weekOffType === "auto" && getEmployeeWeekOffPolicy({ department, designation }).mode === "fixed")) && (
                  <Sel
                    value={weekOffDay}
                    onChange={setWeekOffDay}
                    options={["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]}
                  />
                )}
              </div>
            </Field>
            <Field label="Branch">
              <Sel value={branch} onChange={setBranch} placeholder="Select branch" options={BRANCHES} />
            </Field>
            <Field label="Employment Type">
              <Sel value={employmentType} onChange={setEmploymentType} options={["Full-time", "Part-time", "Contract", "Intern"]} />
            </Field>
            <Field label="Date of Joining">
              <Input type="date" value={joiningDate} onChange={(x) => setJoiningDate(x.target.value)} />
            </Field>
            <Field label="Phone" error={phone && !/^[+\d\s-]{8,}$/.test(phone) ? "Invalid phone" : undefined}>
              <Input value={phone} onChange={(x) => setPhone(x.target.value)} placeholder="+91 98765 43210" />
            </Field>
            <Field label="Status">
              <Sel value={status} onChange={setStatus} options={["Active", "Probation", "On Notice", "Resigned", "Inactive"]} />
            </Field>
            <Field label="Reporting Manager / HR / Lead">
              <select
                value={managerId}
                onChange={(x) => setManagerId(x.target.value)}
                className="w-full h-9 rounded-md border border-input bg-background px-3 py-1.5 text-xs text-foreground"
              >
                <option value="">None / Unassigned</option>
                <option value="ADM-001">Super Admin (Primary Administrator)</option>
                {managerOptions.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.designation || "Staff"} • {m.role === "hr_admin" ? "HR Admin" : m.role === "manager" ? "Manager" : m.department || "Leadership"})
                  </option>
                ))}
              </select>
            </Field>
          </div>
        )}

        {tab === "edu" && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Highest Qualification">
              <Input value={qualification} onChange={(x) => setQualification(x.target.value)} placeholder="e.g. B.Tech / MBA / Degree" />
            </Field>
            <Field label="University / Institute">
              <Input value={institution} onChange={(x) => setInstitution(x.target.value)} placeholder="e.g. Osmania University" />
            </Field>
            <Field label="Graduation Year">
              <Input type="number" value={graduationYear} onChange={(x) => setGraduationYear(x.target.value)} placeholder="e.g. 2022" />
            </Field>
            <Field label="Grade / CGPA">
              <Input value={grade} onChange={(x) => setGrade(x.target.value)} placeholder="e.g. 8.2 CGPA / 78%" />
            </Field>
            <Field label="Total Prior Experience (Years)">
              <Input type="number" step="0.5" value={experienceYears} onChange={(x) => setExperienceYears(x.target.value)} placeholder="e.g. 2" />
            </Field>
            <Field label="Previous Organization">
              <Input value={previousCompany} onChange={(x) => setPreviousCompany(x.target.value)} placeholder="Company name" />
            </Field>
            <Field label="Previous Designation">
              <Input value={previousDesignation} onChange={(x) => setPreviousDesignation(x.target.value)} placeholder="Role title" />
            </Field>
            <Field label="Core Skills">
              <Input value={skills} onChange={(x) => setSkills(x.target.value)} placeholder="e.g. Figma, UI/UX, Photoshop" />
            </Field>
          </div>
        )}

        {tab === "bank" && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Annual Basic Salary (₹)">
              <Input type="number" value={annualCTC} onChange={(x) => setAnnualCTC(x.target.value)} placeholder="e.g. 240000" />
            </Field>
            <Field label="Payment Mode">
              <Sel value={paymentMethod} onChange={setPaymentMethod} placeholder="Select payment mode" options={["Corporate NEFT", "RTGS Direct", "Bank Account Transfer"]} />
            </Field>
            <Field label="Bank Name">
              <Input value={bankName} onChange={(x) => setBankName(x.target.value)} placeholder="e.g. Union Bank of India" />
            </Field>
            <Field label="Account Number">
              <Input value={accountNumber} onChange={(x) => setAccountNumber(x.target.value)} placeholder="e.g. 425402010893827" />
            </Field>
            <div className="sm:col-span-2">
              <Field label="Bank IFSC Code">
                <Input value={ifscCode} onChange={(x) => setIfscCode(x.target.value.toUpperCase())} placeholder="e.g. UBIN0542547" className="font-mono uppercase" />
              </Field>
            </div>
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button
            disabled={designation.length < 2 || saving}
            onClick={async () => {
              setSaving(true);
              try {
                const annualNum = Number(annualCTC) || 0;
                await onSave({
                  avatarUrl: avatarUrl || "",
                  dob,
                  gender: gender || "",
                  bloodGroup: bloodGroup || "",
                  maritalStatus: (maritalStatus || "") as any,
                  personalEmail: personalEmail.trim(),
                  emergencyContact: emergencyContact.trim(),
                  address: address.trim(),
                  pan: pan.trim().toUpperCase(),
                  aadhaarNumber: aadhaarNumber.trim(),
                  aadharLast4: aadhaarNumber ? aadhaarNumber.slice(-4) : undefined,
                  designation,
                  department,
                  branch: (branch || e.branch) as any,
                  employmentType: employmentType as any,
                  joiningDate,
                  phone,
                  team: department,
                  managerId: managerId || null,
                  weekOffType: getEmployeeWeekOffPolicy({
                    department,
                    designation,
                    weekOffType: weekOffType === "auto" ? undefined : weekOffType,
                    weekOffDay,
                  }).mode,
                  weekOffDay:
                    getEmployeeWeekOffPolicy({
                      department,
                      designation,
                      weekOffType: weekOffType === "auto" ? undefined : weekOffType,
                      weekOffDay,
                    }).defaultDay || "",
                  status: status as EmploymentStatus,
                  qualification: qualification.trim(),
                  institution: institution.trim(),
                  graduationYear: graduationYear ? Number(graduationYear) : undefined,
                  grade: grade.trim(),
                  experienceYears: experienceYears !== "" ? Number(experienceYears) : undefined,
                  previousCompany: previousCompany.trim(),
                  previousDesignation: previousDesignation.trim(),
                  skills: skills.trim(),
                  annualCTC: annualNum,
                  monthlyGross: Math.round(annualNum / 12),
                  bankName: bankName.trim(),
                  accountNumber: accountNumber.trim(),
                  bankLast4: accountNumber ? accountNumber.trim().slice(-4) : e.bankLast4,
                  ifscCode: ifscCode.trim().toUpperCase(),
                  paymentMethod: paymentMethod || "",
                });
              } finally {
                setSaving(false);
              }
            }}
          >
            {saving ? "Saving..." : "Save changes"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
