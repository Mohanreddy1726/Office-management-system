"use client";

// RenDesk demo store: single source of truth for mock data, demo session,
// UI prefs and simulated workflows. Persisted to localStorage (frontend only).
import { createContext, useContext, useEffect, useMemo, useRef, useState, useCallback, type ReactNode } from "react";
import { seedState, DEMO_EMPLOYEES } from "./seed";
import { classifyLoginTime, generateNextGvkEmployeeId, GVK_LEAVE_POLICIES } from "@/lib/policies";
import type {
  AppState, Session, Prefs, Role, Employee, AttendanceRecord, AttendanceCorrection, LeaveRequest, NotificationItem,
  DocumentRecord, MailEntry, Announcement, Asset, Goal, UserAccount, AuditEntry, PayrollRun, Reimbursement,
  BiometricDevice, BiometricMapping, UnmappedBiometricId, Shift, Holiday, OnboardingTask, Review, ImportBatch, Joiner, Resignation, Branch,
  CompOffCreditRequest, CompOffBalanceSummary, CompOffDayType, MonthlyAttendanceConfirmationRecord,
} from "./types";

const KEY = "rendesk-v5";

export interface Store {
  data: AppState;
  session: Session | null;
  prefs: Prefs;
  hydrated: boolean;
  attendanceSynced: boolean;
  // session & prefs
  signIn: (role: Role, details?: Partial<Session>) => void;
  signOut: () => void;
  switchRole: (role: Role, targetUser?: { userId: string; name?: string; email?: string; role?: Role }) => void;
  setPref: (patch: Partial<Prefs>) => void;
  resetDemo: () => void;
  // helpers
  me: () => Employee | null;
  emp: (id: string) => Employee | undefined;
  can: (module: string, action: string) => boolean;
  audit: (e: Omit<AuditEntry, "id" | "timestamp">) => void;
  // employees
  refreshEmployees: (force?: boolean) => Promise<void>;
  addEmployee: (e: Omit<Employee, "id"> & { id?: string }) => string;
  updateEmployee: (id: string, patch: Partial<Employee>, auditNote?: string) => void;
  deleteEmployee: (id: string, skipApi?: boolean) => void;
  // attendance
  addCorrection: (c: Omit<AttendanceCorrection, "id" | "submittedAt" | "status">) => void;
  decideCorrection: (id: string, decision: "Approved" | "Rejected" | "Clarification", note: string) => void;
  confirmAttendance: (recordId: string) => void;
  advanceAttendance: (recordId: string, note?: string) => void;
  disputeAttendance: (recordId: string) => void;
  bulkConfirmAttendance: (recordIds: string[]) => void;
  lockAttendance: (recordIds: string[]) => void;
  setAttendanceRecords: (records: AttendanceRecord[]) => void;
  refreshAttendance: (force?: boolean) => Promise<void>;
  refreshMonthlyConfirmations: (period?: string, force?: boolean) => Promise<void>;
  confirmMonthlyAttendance: (payload: {
    employeeId?: string;
    period: string;
    remarks?: string;
  }) => Promise<{
    ok: boolean;
    error?: string;
    confirmation?: MonthlyAttendanceConfirmationRecord;
    leaveAllocated?: {
      allocated: boolean;
      period: string;
      benefitPeriod: string;
      benefitMonthLabel: string;
      balance: { total: number; used: number; remaining: number };
    };
  }>;
  addImport: (b: Omit<ImportBatch, "id">) => void;
  addDevice: (d: Omit<BiometricDevice, "id" | "lastSync" | "status">) => void;
  addMapping: (m: Omit<BiometricMapping, "id" | "status">) => "ok" | "duplicate";
  setBiometricSnapshot: (payload: {
    devices?: BiometricDevice[];
    mappings?: BiometricMapping[];
    unmappedIds?: UnmappedBiometricId[];
  }) => void;
  addShift: (s: Omit<Shift, "id">) => void;
  updateShift: (id: string, patch: Partial<Omit<Shift, "id">>) => void;
  deleteShift: (id: string) => void;
  refreshHolidays: (force?: boolean) => Promise<void>;
  addHoliday: (h: Omit<Holiday, "id">) => Promise<{ ok: boolean; error?: string }>;
  deleteHoliday: (id: string) => Promise<{ ok: boolean; error?: string }>;
  // leave & comp-off
  applyLeave: (l: Omit<LeaveRequest, "id" | "timeline" | "status">) => Promise<{ ok: boolean; autoApproved?: boolean; error?: string }>;
  decideLeave: (id: string, decision: "Approved" | "Rejected" | "Clarification", note: string) => void;
  deleteLeave: (id: string) => void;
  refreshLeaves: (force?: boolean) => Promise<void>;
  setLeaveRecords: (records: LeaveRequest[]) => void;
  refreshCompOffs: (force?: boolean) => Promise<void>;
  requestCompOff: (payload: {
    employeeId?: string;
    workedDate: string;
    days: number;
    dayType: CompOffDayType;
    reason: string;
  }) => Promise<{ ok: boolean; error?: string; request?: CompOffCreditRequest }>;
  decideCompOff: (
    id: string,
    decision: "Approved" | "Rejected",
    note: string
  ) => Promise<{ ok: boolean; error?: string }>;
  // payroll
  createPayrollRun: (period: string) => void;
  advancePayroll: (id: string, to: PayrollRun["status"], by: string, note?: string) => void;
  reopenPayroll: (id: string, reason: string) => void;
  addReimbursement: (r: Omit<Reimbursement, "id">) => void;
  decideReimbursement: (id: string, status: Reimbursement["status"], note?: string) => void;
  // documents
  pendingDocumentsCount: number;
  refreshDocuments: (full?: boolean, force?: boolean) => Promise<void>;
  addDocument: (d: Omit<DocumentRecord, "id" | "version">) => Promise<{ ok: boolean; error?: string; status?: DocumentRecord["status"] }>;
  decideDocument: (id: string, status: DocumentRecord["status"]) => Promise<void>;
  acceptOnboardingLetter: (id: string, signatureName?: string) => Promise<{ ok: boolean; error?: string }>;
  generateOnboardingLetters: (employeeId: string) => Promise<{ ok: boolean; created?: number; error?: string }>;
  // mail
  addMail: (m: Omit<MailEntry, "id" | "refNo" | "timeline" | "channel"> & { channel?: MailEntry["channel"] }) => void;
  updateMail: (id: string, patch: Partial<MailEntry>, event?: string) => void;
  setMailRecords: (records: MailEntry[]) => void;
  setGmail: (connected: boolean) => void;
  // notifications
  notify: (n: Omit<NotificationItem, "id" | "timestamp" | "read">) => void;
  markRead: (id: string) => void;
  markAllRead: () => void;
  clearNotifications: () => void;
  addAnnouncement: (a: Omit<Announcement, "id">) => void;
  deleteAnnouncement: (id: string) => void;
  // assets
  refreshAssets: (force?: boolean) => Promise<void>;
  addAsset: (a: Omit<Asset, "id" | "history" | "status">) => Promise<{ ok: boolean; error?: string }>;
  issueAsset: (id: string, employeeId: string, note?: string) => Promise<{ ok: boolean; error?: string }>;
  returnAsset: (id: string, condition: Asset["condition"], note?: string) => Promise<{ ok: boolean; error?: string }>;
  acceptAsset: (id: string, signatureName?: string) => Promise<{ ok: boolean; error?: string }>;
  declineAsset: (id: string, reason: string) => Promise<{ ok: boolean; error?: string }>;
  // performance
  addGoal: (g: Omit<Goal, "id">) => void;
  updateGoal: (id: string, patch: Partial<Goal>) => void;
  advanceReview: (id: string, patch: Partial<Review>, next: Review["stage"]) => void;
  addOnboardingTaskUpdate: (taskId: string, status: OnboardingTask["status"]) => void;
  addOnboardingTask: (t: Omit<OnboardingTask, "id">) => void;
  addJoiner: (j: Omit<Joiner, "id" | "checklistCompletion"> & { checklistCompletion?: number }) => void;
  addResignation: (
    r: Omit<
      Resignation,
      | "id"
      | "managerApproval"
      | "hrApproval"
      | "handoverDone"
      | "assetReturnDone"
      | "documentClearance"
      | "financeClearance"
      | "settlementDone"
      | "accountDeactivated"
      | "status"
    > &
      Partial<Resignation>
  ) => Promise<{ ok: boolean; error?: string; resignation?: Resignation }>;
  decideResignation: (
    id: string,
    decision: "approve" | "reject",
    reason?: string
  ) => Promise<{ ok: boolean; error?: string; resignation?: Resignation; experienceLetterDocId?: string }>;
  refreshResignations: (force?: boolean) => Promise<void>;
  // admin
  addUser: (u: Omit<UserAccount, "id" | "lastActivity">) => void;
  updateUser: (id: string, patch: Partial<UserAccount>) => void;
  setPermission: (module: string, role: Role, action: string, value: boolean) => void;
}

const Ctx = createContext<Store | null>(null);

const parseTimeToMinutes = (str?: string): number | null => {
  if (!str) return null;
  const clean = str.toLowerCase().trim();
  const isPm = clean.includes("pm");
  const isAm = clean.includes("am");
  const bare = clean.replace(/am|pm/g, "").trim();
  const parts = bare.split(":");
  if (parts.length < 2) return null;
  let h = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);
  if (isNaN(h) || isNaN(m)) return null;
  if (isPm && h < 12) h += 12;
  if (isAm && h === 12) h = 0;
  return h * 60 + m;
};

function mapApiDocument(doc: any): DocumentRecord | null {
  if (!doc?.employeeId || doc.category === "Company Policy" || doc.category === "Policies") {
    return null;
  }
  return {
    id: doc.docId || doc._id || `DOC-${Date.now()}`,
    name: doc.title || "Untitled Document",
    category: doc.category || "Identity",
    ownerId: doc.employeeId,
    uploadedBy: doc.uploadedBy || doc.employeeName || "HR Admin",
    uploadedAt: doc.createdAt
      ? new Date(doc.createdAt).toISOString().slice(0, 10)
      : new Date().toISOString().slice(0, 10),
    expiresAt: doc.expiryDate || "",
    size: doc.fileSize || "—",
    status: (doc.status === "Pending" ? "Pending Verification" : doc.status) || "Verified",
    version: doc.version || 1,
    fileUrl: doc.fileUrl || undefined,
    fileType: doc.fileType || undefined,
    verifiedBy: doc.verifiedBy || undefined,
    notes: doc.notes || undefined,
    docNumber: doc.docNumber || undefined,
    confidentiality: doc.confidentiality || undefined,
    issueDate: doc.issueDate || undefined,
    letterType: doc.letterType || undefined,
    letterData: doc.letterData || undefined,
    acceptanceStatus: doc.acceptanceStatus || undefined,
    acceptedAt: doc.acceptedAt ? new Date(doc.acceptedAt).toISOString() : undefined,
    acceptedBy: doc.acceptedBy || undefined,
    systemGenerated: Boolean(doc.systemGenerated),
  };
}

function mapApiAsset(a: any): Asset {
  const assignedToId = typeof a.assignedTo === "object" ? a.assignedTo?.employeeId : a.assignedTo;
  return {
    id: a.assetTag || a.assetId || a._id || `AST-${Date.now()}`,
    name: a.name || "Company Equipment",
    category: a.category || "Laptop",
    brandModel: a.brandModel || a.name || "",
    serial: a.serialNumber || a.serial || "",
    assetTag: a.assetTag || a.assetId || undefined,
    vendor: a.vendor || undefined,
    invoiceNo: a.invoiceNo || undefined,
    branch: (a.branch as Branch) || "Hyderabad",
    assignedTo: assignedToId || null,
    purchaseDate: a.purchaseDate || new Date().toISOString().slice(0, 10),
    purchaseValue: a.purchaseValue || 0,
    warrantyExpiry: a.warrantyExpiry || "",
    condition: a.condition || (a.assignedTo?.conditionAtIssue as any) || "Good",
    status: a.status || "Available",
    acceptanceStatus: a.acceptanceStatus || undefined,
    termsAccepted: Boolean(a.termsAccepted),
    termsAcceptedAt: a.termsAcceptedAt || undefined,
    termsVersion: a.termsVersion || undefined,
    employeeSignature: a.employeeSignature || undefined,
    declineReason: a.declineReason || undefined,
    assignedAt: a.assignedAt || undefined,
    assignedBy: a.assignedBy || undefined,
    specs: a.specs || undefined,
    notes: a.notes || undefined,
    history: Array.isArray(a.history) ? a.history : [],
  };
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<AppState>(() => seedState());
  const [session, setSession] = useState<Session | null>(null);
  const [prefs, setPrefs] = useState<Prefs>({ sidebarCollapsed: false, branch: "All Branches" });
  const [pendingDocumentsCount, setPendingDocumentsCount] = useState(0);
  const [attendanceSynced, setAttendanceSynced] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const lastSyncAtRef = useRef<Record<string, number>>({});
  const inFlightSyncRef = useRef<Map<string, Promise<void>>>(new Map());

  const runDedupedSync = useCallback(
    (key: string, fn: () => Promise<void>, force = false, ttlMs = 45_000): Promise<void> => {
      const existing = inFlightSyncRef.current.get(key);
      if (existing) return existing;
      if (!force) {
        const last = lastSyncAtRef.current[key] || 0;
        if (last && Date.now() - last < ttlMs) {
          return Promise.resolve();
        }
      }
      const p = fn()
        .then(() => {
          lastSyncAtRef.current[key] = Date.now();
        })
        .finally(() => {
          inFlightSyncRef.current.delete(key);
        });
      inFlightSyncRef.current.set(key, p);
      return p;
    },
    []
  );

  useEffect(() => {
    try {
      // Clear legacy storage if present so stale cached statuses do not linger
      if (typeof window !== "undefined") {
        window.localStorage.removeItem("rendesk-v4");
        window.localStorage.removeItem("rendesk-v3");
        window.localStorage.removeItem("rendesk-v2");
        window.localStorage.removeItem("rendesk-demo-v1");
      }
      const raw = window.localStorage.getItem(KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed?.data) {
          const generalShift: Shift = {
            id: "SH-GEN",
            name: "General Shift",
            start: "10:00",
            end: "18:30",
            breakMinutes: 60,
            graceMinutes: 10,
            weeklyOffs: ["Sunday"],
            minFullDayHours: 8.5,
            minHalfDayHours: 4,
            overtimeEligible: false,
            branches: ["Hyderabad", "Warangal", "Vijayawada", "Visakhapatnam"],
            overnight: false,
          };
          // Use General Shift only as fallback if no shifts cached yet; syncShiftsAsync hydrates from MongoDB
          if (!Array.isArray(parsed.data.shifts) || parsed.data.shifts.length === 0) {
            parsed.data.shifts = [generalShift];
          }
          parsed.data.leavePolicies = GVK_LEAVE_POLICIES;

          // Keep cached attendance across reload so Net In-Hand Salary never flickers to 0-LOP before sync; syncAttendance overwrites cleanly from MongoDB
          parsed.data.leaves = [];
          parsed.data.leaveBalances = {};
          parsed.data.monthlyConfirmations = Array.isArray(parsed.data.monthlyConfirmations)
            ? parsed.data.monthlyConfirmations
            : [];
          parsed.data.compOffRequests = [];
          parsed.data.compOffBalances = {};
          parsed.data.assets = [];
          parsed.data.notifications = [];
          parsed.data.announcements = [];
          parsed.data.mappings = [];
          parsed.data.unmappedIds = [];
          // Filter out stale unverified employees lingering in localStorage
          if (Array.isArray(parsed.data.employees)) {
            parsed.data.employees = parsed.data.employees.filter((e: any) => e.status !== "Pending Verification");
          }
          // Authoritative employee-only documents always come from MongoDB
          if (Array.isArray(parsed.data.documents)) {
            parsed.data.documents = parsed.data.documents.filter(
              (doc: any) => Boolean(doc?.ownerId) && doc?.category !== "Company Policy" && doc?.category !== "Policies"
            );
          }
          setData(parsed.data);
        }
        setSession(parsed?.session ?? null);
        setPrefs(parsed?.prefs ?? prefs);
      }
    } catch {
      // ignore corrupt storage
    }
    setHydrated(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    fetch("/api/auth/me")
      .then((res) => (res.ok ? res.json() : null))
      .then((resData) => {
        if (resData?.authenticated && resData.user) {
          const u = resData.user;
          const origRole = (u.originalRole || u.role) as Role;
          const origUserId = u.originalUserId || u.employeeId || u.userId;
          const origName = u.originalName || u.name;
          const currentUserId = u.employeeId || u.userId;
          const empStatus = (resData.employee?.status || u.employeeStatus) as Session["employeeStatus"];

          setSession((prev) => {
            if (
              prev &&
              prev.userId === currentUserId &&
              prev.role === (u.role as Role) &&
              prev.name === u.name &&
              prev.email === u.email &&
              prev.branch === u.branch &&
              prev.employeeStatus === empStatus &&
              prev.originalRole === origRole
            ) {
              return prev;
            }
            return {
              userId: currentUserId,
              role: u.role as Role,
              name: u.name,
              email: u.email,
              employeeId: u.employeeId,
              branch: u.branch,
              employeeStatus: empStatus,
              originalRole: origRole,
              originalUserId: origUserId,
              originalName: origName,
            };
          });
        }
      })
      .catch(() => {});
  }, []);

  const actorHeaders = useCallback(
    (sess: Session | null): Record<string, string> => {
      if (!sess) return {};
      const headers: Record<string, string> = {
        "x-user-role": sess.role,
        "x-user-id": sess.userId,
      };
      if (sess.employeeId) headers["x-employee-id"] = sess.employeeId;
      if (sess.name) headers["x-user-name"] = sess.name;
      if (sess.email) headers["x-user-email"] = sess.email;
      return headers;
    },
    []
  );

  const fetchLeavesAsync = useCallback(
    (force = false) =>
      runDedupedSync(
        "leaves",
        async () => {
          try {
            const res = await fetch("/api/leave", {
        cache: "no-store",
        headers: actorHeaders(session),
      });
      if (res.ok) {
        const resData = await res.json();
        if (resData?.success && Array.isArray(resData.requests)) {
          const serverLeaves: LeaveRequest[] = resData.requests.map((req: any) => ({
            id: req.id || req._id,
            employeeId: req.employeeId,
            type: req.type || req.leaveType || "Emergency Leave",
            startDate: req.startDate,
            endDate: req.endDate,
            days: req.days || req.daysCount || 1,
            halfDay: req.halfDay,
            reason: req.reason || "Personal Leave",
            reasonCategory: req.reasonCategory,
            handoverEmployeeId: req.handoverEmployeeId,
            emergencyContact: req.emergencyContact,
            documentNote: req.documentNote,
            status: req.status || "Submitted",
            managerDecision: req.managerDecision,
            managerNote: req.managerNote,
            decisionNote:
              req.decisionNote ||
              (Array.isArray(req.timeline)
                ? [...req.timeline].reverse().find((t: any) => (t.stage === "Rejected" || t.stage === "Clarification") && t.note)?.note
                : undefined),
            reviewedBy: req.reviewedBy,
            reviewedAt: req.reviewedAt,
            timeline: Array.isArray(req.timeline) ? req.timeline : [],
          }));

          setData((d) => {
            let updatedBalances = { ...d.leaveBalances };
            const updatedCompOffBalances: Record<string, CompOffBalanceSummary> = {
              ...(d.compOffBalances || {}),
            };
            if (resData.compOffBalances && typeof resData.compOffBalances === "object") {
              for (const [empId, co] of Object.entries<any>(resData.compOffBalances)) {
                updatedCompOffBalances[empId] = {
                  total: Number(co?.total ?? 0),
                  used: Number(co?.used ?? 0),
                  remaining: Number(co?.remaining ?? 0),
                };
                updatedBalances[empId] = {
                  ...(updatedBalances[empId] || {}),
                  "Comp-Off": Number(co?.remaining ?? 0),
                  "Comp-Off Earned": Number(co?.total ?? 0),
                  "Comp-Off Used": Number(co?.used ?? 0),
                };
              }
            }
            if (resData.leaveBalances && typeof resData.leaveBalances === "object") {
              for (const [empId, lb] of Object.entries<any>(resData.leaveBalances)) {
                updatedBalances[empId] = {
                  ...(updatedBalances[empId] || {}),
                  "Emergency Leave": Number(lb?.emergencyRemaining ?? 0),
                  "Emergency Leave Earned": Number(lb?.emergencyTotal ?? 0),
                  "Emergency Leave Used": Number(lb?.emergencyUsed ?? 0),
                };
              }
            }
            if (resData.balance?.employeeId) {
              const b = resData.balance;
              const coTotal = Number(b.compOff?.total ?? 0);
              const coUsed = Number(b.compOff?.used ?? 0);
              const coRem = Number(b.compOff?.remaining ?? 0);
              updatedCompOffBalances[b.employeeId] = { total: coTotal, used: coUsed, remaining: coRem };
              updatedBalances[b.employeeId] = {
                ...(updatedBalances[b.employeeId] || {}),
                "Emergency Leave": Number(b.casualLeave?.remaining ?? 0),
                "Emergency Leave Earned": Number(b.casualLeave?.total ?? 0),
                "Emergency Leave Used": Number(b.casualLeave?.used ?? 0),
                "Comp-Off": coRem,
                "Comp-Off Earned": coTotal,
                "Comp-Off Used": coUsed,
              };
            }

            return {
              ...d,
              leaves: serverLeaves.sort((a, b) => b.startDate.localeCompare(a.startDate)),
              leaveBalances: updatedBalances,
              compOffBalances: updatedCompOffBalances,
            };
          });
        }
      }
          } catch (err) {
            console.warn("[syncLeaves error]", err);
          }
        },
        force
      ),
    [session, actorHeaders, runDedupedSync]
  );

  const fetchCompOffsAsync = useCallback(
    (force = false) =>
      runDedupedSync(
        "compoffs",
        async () => {
          try {
            const res = await fetch("/api/comp-off", {
        cache: "no-store",
        headers: actorHeaders(session),
      });
      if (!res.ok) return;
      const resData = await res.json();
      if (!resData?.success) return;
      setData((d) => {
        const updatedBalances = { ...d.leaveBalances };
        const updatedCompOffBalances: Record<string, CompOffBalanceSummary> = {
          ...(d.compOffBalances || {}),
        };
        if (resData.compOffBalances && typeof resData.compOffBalances === "object") {
          for (const [empId, co] of Object.entries<any>(resData.compOffBalances)) {
            updatedCompOffBalances[empId] = {
              total: Number(co?.total ?? 0),
              used: Number(co?.used ?? 0),
              remaining: Number(co?.remaining ?? 0),
            };
            updatedBalances[empId] = {
              ...(updatedBalances[empId] || {}),
              "Comp-Off": Number(co?.remaining ?? 0),
              "Comp-Off Earned": Number(co?.total ?? 0),
              "Comp-Off Used": Number(co?.used ?? 0),
            };
          }
        }
        return {
          ...d,
          compOffRequests: Array.isArray(resData.requests) ? resData.requests : d.compOffRequests,
          leaveBalances: updatedBalances,
          compOffBalances: updatedCompOffBalances,
        };
      });
          } catch (err) {
            console.warn("[syncCompOffs error]", err);
          }
        },
        force
      ),
    [session, actorHeaders, runDedupedSync]
  );

  const syncNotificationsAsync = useCallback(
    (force = false) =>
      runDedupedSync(
        "notifications",
        async () => {
          try {
            const userKey = session?.userId || session?.employeeId || "";
      const res = await fetch("/api/notifications", {
        cache: "no-store",
        headers: {
          "x-user-role": session?.role || "employee",
          "x-user-id": userKey,
          "x-user-branch": session?.branch || "",
        },
      });
      if (res.ok) {
        const resData = await res.json();
        if (resData?.success) {
          setData((d) => {
            const annsList = Array.isArray(resData.announcementsList) ? resData.announcementsList : [];
            const notifsList = Array.isArray(resData.notificationsList) ? resData.notificationsList : [];

            const parseEpoch = (val?: string | Date) => {
              if (!val) return 0;
              const str = typeof val === "string" && val.includes(" ") && !val.includes("T") ? val.replace(" ", "T") : val;
              const ms = new Date(str).getTime();
              return Number.isNaN(ms) ? 0 : ms;
            };

            const isItemRead = (raw: any) => {
              if (Array.isArray(raw.readBy) && userKey) {
                return raw.readBy.includes(userKey) || (session?.employeeId ? raw.readBy.includes(session.employeeId) : false);
              }
              return Boolean(raw.read);
            };

            const authoritativeAnnouncements: Announcement[] = annsList.map((ann: any) => ({
              id: ann.id || ann._id,
              title: ann.title,
              message: ann.message || ann.description || "",
              audience: ann.audience || "All Employees",
              scope: ann.scope || ann.targetBranch || ann.targetDepartment,
              priority: (ann.priority === "High" ? "High" : "Normal") as "Normal" | "High",
              publishAt: ann.publishAt || (ann.createdAt ? new Date(ann.createdAt).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10)),
              expiresAt: ann.expiresAt || "",
            }));

            const mappedWithEpoch: Array<{ item: NotificationItem; epoch: number }> = notifsList.map((n: any) => {
              const ts = n.timestamp || (n.createdAt ? new Date(n.createdAt).toISOString().slice(0, 16).replace("T", " ") : "Just now");
              return {
                epoch: parseEpoch(n.createdAt || n.timestamp),
                item: {
                  id: n.id || n._id,
                  category: n.category || "System",
                  title: n.title,
                  description: n.description || n.message || "",
                  timestamp: ts,
                  read: isItemRead(n),
                  priority: (n.priority === "High" ? "High" : "Normal") as "Normal" | "High",
                  link: n.link || "/notifications",
                },
              };
            });

            for (const rawAnn of annsList) {
              const annId = rawAnn.id || rawAnn._id;
              const annNotifId = `NT-ANN-${annId}`;
              if (!mappedWithEpoch.some((x) => x.item.id === annNotifId)) {
                const ts = rawAnn.timestamp || rawAnn.publishAt || (rawAnn.createdAt ? new Date(rawAnn.createdAt).toISOString().slice(0, 16).replace("T", " ") : "");
                mappedWithEpoch.push({
                  epoch: parseEpoch(rawAnn.createdAt || rawAnn.timestamp || rawAnn.publishAt),
                  item: {
                    id: annNotifId,
                    category: "Announcements",
                    title: rawAnn.title,
                    description: rawAnn.message || rawAnn.description || "",
                    timestamp: ts,
                    read: isItemRead(rawAnn),
                    priority: (rawAnn.priority === "High" ? "High" : "Normal") as "Normal" | "High",
                    link: rawAnn.link || "/notifications",
                  },
                });
              }
            }

            // Always sort newest notifications first
            mappedWithEpoch.sort((a, b) => b.epoch - a.epoch);
            const authoritativeNotifications = mappedWithEpoch.map((x) => x.item);

            return {
              ...d,
              announcements: authoritativeAnnouncements,
              notifications: authoritativeNotifications,
            };
          });
        }
      }
          } catch {}
        },
        force
      ),
    [session, runDedupedSync]
  );

  const syncDocumentsAsync = useCallback(
    async (full = true, force = false) => {
      if (!session) return;
      if (!full && !force) {
        const fullAt = lastSyncAtRef.current["documents_full"] || 0;
        if (fullAt && Date.now() - fullAt < 45_000) return;
      }
      const key = full ? "documents_full" : "documents_summary";
      return runDedupedSync(
        key,
        async () => {
          try {
            const res = await fetch(full ? "/api/documents" : "/api/documents?summary=1", {
              cache: "no-store",
            });
            if (!res.ok) return;
            const resData = await res.json();
            if (resData?.success && Array.isArray(resData.documents)) {
              const dbDocs = resData.documents
                .map(mapApiDocument)
                .filter((x: DocumentRecord | null): x is DocumentRecord => x !== null);
              const derivedPending = dbDocs.filter(
                (x: DocumentRecord) =>
                  x.status === "Pending Verification" ||
                  (session?.role === "employee" && x.status === "Pending Acceptance")
              ).length;
              setPendingDocumentsCount(typeof resData.pendingCount === "number" ? resData.pendingCount : derivedPending);
              setData((d) => {
                if (full) {
                  lastSyncAtRef.current["documents_summary"] = Date.now();
                  return { ...d, documents: dbDocs };
                }
                const prevFileById = new Map(
                  d.documents.filter((p) => Boolean(p.fileUrl)).map((p) => [p.id, p.fileUrl])
                );
                const merged = dbDocs.map((doc: DocumentRecord) => ({
                  ...doc,
                  fileUrl: doc.fileUrl || prevFileById.get(doc.id),
                }));
                return { ...d, documents: merged };
              });
            }
          } catch {}
        },
        force
      );
    },
    [session, runDedupedSync]
  );

  const syncAssetsAsync = useCallback(
    (force = false) => {
      if (!session) return Promise.resolve();
      return runDedupedSync(
        "assets",
        async () => {
          try {
            const res = await fetch("/api/assets", { cache: "no-store" });
            if (!res.ok) return;
            const resData = await res.json();
            if (resData?.success && Array.isArray(resData.assets)) {
              const dbAssets: Asset[] = resData.assets.map(mapApiAsset);
              setData((d) => ({ ...d, assets: dbAssets }));
            }
          } catch {}
        },
        force
      );
    },
    [session, runDedupedSync]
  );

  const syncHolidaysAsync = useCallback(
    (force = false) => {
      if (!session) return Promise.resolve();
      return runDedupedSync(
        "holidays",
        async () => {
          try {
            const res = await fetch("/api/holidays", {
              cache: "no-store",
              headers: {
                "x-user-role": session.role,
                "x-user-id": session.userId,
              },
            });
            if (!res.ok) return;
            const resData = await res.json();
            if (resData?.success && Array.isArray(resData.holidays)) {
              const dbHolidays: Holiday[] = resData.holidays.map((h: any) => ({
                id: h.holidayId || h.id || h._id || `HOL-${Date.now()}`,
                name: h.name,
                date: h.date,
                type: h.type || "Public",
                branches: h.branches || "All",
                description: h.description || undefined,
              }));
              setData((d) => ({ ...d, holidays: dbHolidays }));
            }
          } catch {}
        },
        force
      );
    },
    [session, runDedupedSync]
  );

  const syncShiftsAsync = useCallback(
    (force = false) => {
      if (!session) return Promise.resolve();
      return runDedupedSync(
        "shifts",
        async () => {
          try {
            const res = await fetch("/api/shifts", {
              cache: "no-store",
              headers: {
                "x-user-role": session.role,
                "x-user-id": session.userId,
              },
            });
            if (!res.ok) return;
            const resData = await res.json();
            if (resData?.success && Array.isArray(resData.shifts) && resData.shifts.length > 0) {
              setData((d) => ({ ...d, shifts: resData.shifts }));
            }
          } catch {}
        },
        force
      );
    },
    [session, runDedupedSync]
  );

  const syncResignationsAsync = useCallback(
    (force = false) => {
      if (!session) return Promise.resolve();
      return runDedupedSync(
        "resignations",
        async () => {
          try {
            const res = await fetch("/api/resignations", {
              cache: "no-store",
              headers: actorHeaders(session),
            });
            if (!res.ok) return;
            const resData = await res.json();
            if (resData?.success && Array.isArray(resData.resignations)) {
              setData((d) => ({ ...d, resignations: resData.resignations }));
            }
          } catch {}
        },
        force
      );
    },
    [session, actorHeaders, runDedupedSync]
  );

  const syncEmployeesAsync = useCallback(
    (force = false) => {
      if (!session) return Promise.resolve();
      return runDedupedSync(
        "employees",
        async () => {
          try {
            const res = await fetch("/api/employees", { cache: "no-store", headers: actorHeaders(session) });
      if (!res.ok) return;
      const resData = await res.json();
      if (resData?.success && Array.isArray(resData.employees)) {
        setData((d) => {
          const authoritativeEmployees = resData.employees.map((dbEmp: any) => {
            const id = dbEmp.employeeId;
            const b = dbEmp.bankDetails;
            const edu0 = Array.isArray(dbEmp.education) && dbEmp.education.length > 0 ? dbEmp.education[0] : null;
            const exp0 = Array.isArray(dbEmp.experience) && dbEmp.experience.length > 0 ? dbEmp.experience[0] : null;
            const ec = dbEmp.emergencyContact;
            const emergencyStr =
              typeof ec === "string"
                ? ec
                : [ec?.name, ec?.phone].filter(Boolean).join(" • ");
            return {
              id,
              name: dbEmp.name || "",
              avatarUrl: dbEmp.avatarUrl || undefined,
              workEmail: dbEmp.workEmail ?? dbEmp.email ?? "",
              personalEmail: dbEmp.personalEmail ?? "",
              phone: dbEmp.phone ?? "",
              dob: dbEmp.dateOfBirth ?? "",
              gender: dbEmp.gender || undefined,
              maritalStatus: dbEmp.maritalStatus ?? undefined,
              address: dbEmp.address ?? "",
              emergencyContact: emergencyStr || "",
              joiningDate: dbEmp.joiningDate ?? "",
              branch: (dbEmp.branch ?? "") as Branch,
              department: dbEmp.department ?? "",
              team: dbEmp.department ?? dbEmp.team ?? "",
              designation: dbEmp.designation ?? "",
              role: (dbEmp.role || undefined) as Role | undefined,
              employmentType: dbEmp.employmentType ?? "",
              managerId: dbEmp.reportingManagerId || null,
              probationMonths:
                dbEmp.probationMonths !== undefined
                  ? dbEmp.probationMonths
                  : dbEmp.status === "Probation"
                    ? 3
                    : 0,
              status: dbEmp.status || "Pending Verification",
              annualCTC: dbEmp.salary?.annualCtc ?? dbEmp.salary?.ctc ?? 0,
              monthlyGross: dbEmp.salary?.monthlyGross ?? 0,
              salaryStructureId: dbEmp.salaryStructureId || undefined,
              qualification: dbEmp.qualification || edu0?.degree || undefined,
              institution: dbEmp.institution || edu0?.institution || undefined,
              graduationYear:
                dbEmp.graduationYear !== undefined && dbEmp.graduationYear !== null
                  ? Number(dbEmp.graduationYear)
                  : edu0?.yearOfPassing
                    ? Number(edu0.yearOfPassing)
                    : undefined,
              grade: dbEmp.grade || edu0?.percentageOrCgpa || undefined,
              experienceYears:
                dbEmp.experienceYears !== undefined && dbEmp.experienceYears !== null
                  ? Number(dbEmp.experienceYears)
                  : undefined,
              previousCompany: dbEmp.previousCompany || exp0?.companyName || undefined,
              previousDesignation: dbEmp.previousDesignation || exp0?.designation || undefined,
              skills: dbEmp.skills || undefined,
              aadhaarNumber: dbEmp.aadhaarNumber ?? undefined,
              aadharLast4: dbEmp.aadhaarNumber ? String(dbEmp.aadhaarNumber).slice(-4) : undefined,
              pan: dbEmp.panNumber || b?.panNumber || undefined,
              bloodGroup: dbEmp.bloodGroup ?? undefined,
              bankName: b?.bankName || dbEmp.bankName || undefined,
              accountNumber: b?.accountNumber || dbEmp.accountNumber || undefined,
              ifscCode: b?.ifscCode || dbEmp.ifscCode || undefined,
              bankLast4: b?.bankLast4 || (b?.accountNumber ? b.accountNumber.slice(-4) : undefined) || dbEmp.bankLast4 || undefined,
              paymentMethod: dbEmp.paymentMethod || undefined,
              weekOffType: dbEmp.weekOffType || undefined,
              weekOffDay: dbEmp.weekOffDay || undefined,
            };
          });
          return { ...d, employees: authoritativeEmployees };
        });
      }
    } catch {}
        },
        force
      );
    },
    [session, actorHeaders, runDedupedSync]
  );

  const syncAttendanceAsync = useCallback(
    (force = false) =>
      runDedupedSync(
        "attendance",
        async () => {
          try {
            const res = await fetch("/api/attendance?all=true", {
              cache: "no-store",
              headers: session
                ? {
                    "x-user-role": session.role,
                    "x-user-id": session.userId,
                    ...(session.employeeId ? { "x-employee-id": session.employeeId } : {}),
                  }
                : undefined,
            });
            if (!res.ok) return;
            const resData = await res.json();
            if (resData?.success && Array.isArray(resData.records)) {
              setData((d) => ({
                ...d,
                attendance: resData.records,
                ...(Array.isArray(resData.corrections) ? { corrections: resData.corrections } : {}),
              }));
            }
          } catch {
            // keep existing cached attendance
          } finally {
            setAttendanceSynced(true);
          }
        },
        force
      ),
    [session, runDedupedSync]
  );

  const fetchMonthlyConfirmationsAsync = useCallback(
    (period?: string, force = false) => {
      if (!session) return Promise.resolve();
      const targetPeriod =
        period ||
        (() => {
          try {
            return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(0, 7);
          } catch {
            return new Date().toISOString().slice(0, 7);
          }
        })();
      return runDedupedSync(
        `confirmations:${targetPeriod}`,
        async () => {
          try {
            const res = await fetch(
              `/api/attendance/confirm?period=${encodeURIComponent(targetPeriod)}`,
              {
                cache: "no-store",
                headers: actorHeaders(session),
              }
            );
            if (!res.ok) return;
            const resData = await res.json();
            if (resData?.success && Array.isArray(resData.confirmations)) {
              setData((d) => {
                const others = (d.monthlyConfirmations || []).filter(
                  (c) => c.period !== resData.period
                );
                return {
                  ...d,
                  monthlyConfirmations: [...others, ...resData.confirmations],
                };
              });
            }
          } catch {}
        },
        force
      );
    },
    [session, actorHeaders, runDedupedSync]
  );

  useEffect(() => {
    const syncEmployees = () => {
      syncEmployeesAsync();
    };

    const syncAttendance = () => {
      syncAttendanceAsync();
    };


    const syncMail = () => {
      runDedupedSync("mail", async () => {
        try {
          const res = await fetch("/api/mail", { cache: "no-store" });
          const resData = res.ok ? await res.json() : null;
          if (resData?.success && Array.isArray(resData.logs)) {
            const formatted: MailEntry[] = resData.logs.map((m: any) => {
              const createdDate = m.createdAt ? new Date(m.createdAt).toISOString().slice(0, 10) : (m.date || new Date().toISOString().slice(0, 10));
              const channel = m.channel === "Email" ? "Email" : "Physical";
              return {
                id: m._id ? m._id.toString() : (m.id || `ML-${m.refNo}`),
                refNo: m.refNo || `OUT-${Date.now()}`,
                direction: m.direction || "Outgoing",
                date: createdDate,
                sender: m.sender || "System",
                recipient: m.recipient || "Employee",
                subject: m.subject || "Correspondence",
                department: m.department || "Operations",
                ownerId: m.ownerId || "ADM-001",
                priority: m.priority || "Normal",
                status: m.status || (m.direction === "Incoming" ? "Received" : "Dispatched"),
                followUpAt: m.followUpDate || m.followUpAt,
                channel,
                notes: m.notes || "",
                trackingNo: m.trackingNumber || m.trackingNo,
                courierVendor: m.courierVendor || (channel === "Physical" ? (m.channel || "Courier") : "SMTP / Gmail"),
                timeline: Array.isArray(m.timeline)
                  ? m.timeline.map((t: any) => ({
                      at: t.at ? (typeof t.at === "string" ? t.at : new Date(t.at).toISOString().slice(0, 16).replace("T", " ")) : new Date().toISOString().slice(0, 16).replace("T", " "),
                      event: t.event || "Logged",
                      by: t.by || "System",
                    }))
                  : [],
              };
            });
            setData((d) => ({ ...d, mail: formatted }));
          }
        } catch {}
      });
    };

    const syncNotifications = () => {
      syncNotificationsAsync();
    };

    const syncAuditLogs = () => {
      runDedupedSync("audit-logs", async () => {
        try {
          const res = await fetch("/api/audit-logs", { cache: "no-store" });
          const resData = res.ok ? await res.json() : null;
          if (resData?.success && Array.isArray(resData.logs)) {
            setData((d) => {
              const dbLogs: AuditEntry[] = resData.logs.map((l: any) => ({
                id: l._id ? l._id.toString() : (l.id || `AU-${Date.now()}`),
                timestamp: l.createdAt ? new Date(l.createdAt).toISOString().slice(0, 16).replace("T", " ") : (l.timestamp || "Just now"),
                user: l.user || "System",
                action: l.action || "System Event",
                module: l.module || "System",
                record: l.details || l.record || "",
                outcome: l.status === "Failure" ? "Failure" : "Success",
                details: l.details,
              }));
              return { ...d, audit: dbLogs };
            });
          }
        } catch {}
      });
    };

    let lastSyncAt = 0;
    const runAllSync = (force = false) => {
      if (!session) return;
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      const now = Date.now();
      // Only auto-refresh active slices on tab return if >15 minutes elapsed
      if (!force && now - lastSyncAt < 900_000) return;
      lastSyncAt = now;

      const isSuperAdmin = session.role === "super_admin";
      const isAdminOrHr = isSuperAdmin || session.role === "hr_admin";

      syncEmployees();
      syncAttendance();
      fetchLeavesAsync();
      fetchCompOffsAsync();
      syncNotifications();

      if (force) {
        fetchMonthlyConfirmationsAsync();
        syncAssetsAsync();
        syncDocumentsAsync(false);
        syncHolidaysAsync();
        syncShiftsAsync();
        syncResignationsAsync();
        if (isAdminOrHr) syncMail();
        if (isSuperAdmin) syncAuditLogs();
      }
    };

    runAllSync(true);
    const handleVisibility = () => {
      if (document.visibilityState === "visible") runAllSync(false);
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [session, syncEmployeesAsync, syncAttendanceAsync, fetchMonthlyConfirmationsAsync, fetchLeavesAsync, fetchCompOffsAsync, syncNotificationsAsync, syncDocumentsAsync, syncAssetsAsync, syncHolidaysAsync, syncShiftsAsync, syncResignationsAsync]);

  useEffect(() => {
    if (!hydrated) return;
    const timer = setTimeout(() => {
      try {
        // Omit large inline data URLs from localStorage cache; MongoDB holds full document previews
        const cacheableData: AppState = {
          ...data,
          documents: data.documents.map((doc) =>
            doc.fileUrl && doc.fileUrl.length > 50_000 ? { ...doc, fileUrl: undefined } : doc
          ),
        };
        window.localStorage.setItem(KEY, JSON.stringify({ data: cacheableData, session, prefs }));
      } catch {
        // storage full — demo continues in memory
      }
    }, 800);
    return () => clearTimeout(timer);
  }, [data, session, prefs, hydrated]);

  const setAttendanceRecords = useCallback((records: AttendanceRecord[]) => {
    setData((d) => ({ ...d, attendance: records }));
  }, []);

  const setPref = useCallback((patch: Partial<Prefs>) => {
    setPrefs((p) => ({ ...p, ...patch }));
  }, []);

  const setBiometricSnapshot = useCallback(
    (payload: {
      devices?: BiometricDevice[];
      mappings?: BiometricMapping[];
      unmappedIds?: UnmappedBiometricId[];
    }) => {
      setData((d) => ({
        ...d,
        devices: payload.devices ?? d.devices,
        mappings: payload.mappings ?? d.mappings,
        unmappedIds: payload.unmappedIds ?? d.unmappedIds,
      }));
    },
    []
  );

  const setLeaveRecords = useCallback((records: LeaveRequest[]) => {
    setData((d) => ({ ...d, leaves: records }));
  }, []);

  const setMailRecords = useCallback((records: MailEntry[]) => {
    setData((d) => ({ ...d, mail: records }));
  }, []);

  const store = useMemo<Store>(() => {
    const stamp = () => new Date().toISOString().slice(0, 16).replace("T", " ");
    const audit: Store["audit"] = (e) =>
      setData((d) => ({ ...d, audit: [{ id: `AU-${Date.now()}`, timestamp: stamp(), ...e }, ...d.audit] }));

    const s: Store = {
      data, session, prefs, hydrated, attendanceSynced, pendingDocumentsCount,
      refreshEmployees: syncEmployeesAsync,
      refreshAttendance: syncAttendanceAsync,
      refreshMonthlyConfirmations: fetchMonthlyConfirmationsAsync,
      confirmMonthlyAttendance: async ({ employeeId, period, remarks }) => {
        try {
          const res = await fetch("/api/attendance/confirm", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              ...actorHeaders(session),
            },
            body: JSON.stringify({ employeeId, period, remarks }),
          });
          const resData = await res.json().catch(() => null);
          if (!res.ok || !resData?.success) {
            return { ok: false, error: resData?.error || "Failed to confirm attendance." };
          }
          const savedConf = resData.confirmation as MonthlyAttendanceConfirmationRecord;
          const leaveAllocated = resData.leaveAllocated;
          setData((d) => {
            const rest = (d.monthlyConfirmations || []).filter(
              (c) => !(c.employeeId === savedConf.employeeId && c.period === savedConf.period)
            );
            const nextBalances = { ...d.leaveBalances };
            if (leaveAllocated?.balance) {
              nextBalances[savedConf.employeeId] = {
                ...(nextBalances[savedConf.employeeId] || {}),
                "Emergency Leave": Number(leaveAllocated.balance.remaining ?? 0),
                "Emergency Leave Earned": Number(leaveAllocated.balance.total ?? 0),
                "Emergency Leave Used": Number(leaveAllocated.balance.used ?? 0),
              };
            }
            return {
              ...d,
              leaveBalances: nextBalances,
              monthlyConfirmations: [savedConf, ...rest],
              attendance: d.attendance.map((a) =>
                a.employeeId === savedConf.employeeId &&
                a.date.startsWith(savedConf.period) &&
                a.confirmation !== "Locked"
                  ? { ...a, confirmation: "Confirmed" }
                  : a
              ),
            };
          });
          fetchLeavesAsync(true).catch(() => {});
          audit({
            user: session ? nameOf(data, session.userId) : "Admin",
            action: "Confirmed Monthly Attendance",
            module: "Attendance",
            record: `${savedConf.employeeName || savedConf.employeeId} (${savedConf.period})`,
            outcome: "Success",
          });
          return { ok: true, confirmation: savedConf, leaveAllocated };
        } catch (err: any) {
          return { ok: false, error: err?.message || "Network error confirming attendance." };
        }
      },
      refreshDocuments: syncDocumentsAsync,
      refreshAssets: syncAssetsAsync,
      refreshHolidays: syncHolidaysAsync,
      signIn: (role, details) => {
        lastSyncAtRef.current = {};
        const origRole = (details?.originalRole || role) as Role;
        const origUserId = details?.originalUserId || details?.userId || details?.employeeId || DEMO_EMPLOYEES[role];
        const origName = details?.originalName || details?.name;
        setSession({
          userId: details?.userId || details?.employeeId || DEMO_EMPLOYEES[role],
          role,
          name: details?.name,
          email: details?.email,
          employeeId: details?.employeeId,
          originalRole: origRole,
          originalUserId: origUserId,
          originalName: origName,
        });
      },
      signOut: () => {
        lastSyncAtRef.current = {};
        setAttendanceSynced(false);
        setSession(null);
        try {
          if (typeof window !== "undefined") {
            const raw = window.localStorage.getItem(KEY);
            if (raw) {
              const parsed = JSON.parse(raw);
              window.localStorage.setItem(KEY, JSON.stringify({ ...parsed, session: null }));
            }
          }
        } catch {}
      },
      switchRole: (role, targetUser) => {
        lastSyncAtRef.current = {};
        setSession((prev) => {
          const origRole = prev?.originalRole || prev?.role || "super_admin";
          const origUserId = prev?.originalUserId || prev?.userId || "ADM-001";
          const origName = prev?.originalName || prev?.name;
          const origEmail = prev?.email;

          if (targetUser) {
            return {
              userId: targetUser.userId,
              role: targetUser.role || role,
              name: targetUser.name,
              email: targetUser.email,
              employeeId: targetUser.userId,
              originalRole: origRole,
              originalUserId: origUserId,
              originalName: origName,
            };
          }

          // If switching back to original role
          if (role === origRole) {
            return {
              userId: origUserId,
              role: origRole,
              name: origName,
              email: origEmail,
              employeeId: origUserId,
              originalRole: origRole,
              originalUserId: origUserId,
              originalName: origName,
            };
          }

          // If HR Admin or Manager switching to their own employee account
          if (role === "employee" && (origRole === "hr_admin" || origRole === "manager")) {
            return {
              userId: origUserId,
              role: "employee",
              name: origName,
              email: origEmail,
              employeeId: origUserId,
              originalRole: origRole,
              originalUserId: origUserId,
              originalName: origName,
            };
          }

          return {
            userId: prev?.userId || DEMO_EMPLOYEES[role],
            role,
            originalRole: origRole,
            originalUserId: origUserId,
            originalName: origName,
          };
        });
      },
      setPref,
      resetDemo: () => {
        if (typeof window !== "undefined") {
          window.localStorage.removeItem(KEY);
          window.localStorage.removeItem("rendesk-demo-v1");
        }
        setData(seedState());
        audit({ user: "Admin", action: "Reset data", module: "System", record: "All modules", outcome: "Success" });
      },
      me: () => {
        if (!session) return null;
        const emailLower = session.email?.toLowerCase().trim();
        return (
          data.employees.find(
            (e) =>
              (session.employeeId && e.id === session.employeeId) ||
              e.id === session.userId ||
              (emailLower &&
                (e.personalEmail?.toLowerCase() === emailLower ||
                  e.workEmail?.toLowerCase() === emailLower))
          ) ?? null
        );
      },
      emp: (id) => data.employees.find((e) => e.id === id),
      can: (module, action) => {
        if (!session) return false;
        const m = data.permissions[module];
        return Boolean(m?.[session.role]?.[action as keyof (typeof m)[Role]]);
      },
      audit,
      addEmployee: (e) => {
        const id = e.id || generateNextGvkEmployeeId(data.employees.map((emp) => emp.id));
        setData((d) => ({ ...d, employees: [...d.employees, { ...e, id }] }));
        audit({ user: session ? nameOf(data, session.userId) : "Demo", action: "Created employee", module: "Employees", record: `${id} ${e.name}`, outcome: "Success" });
        return id;
      },
      updateEmployee: (id, patch, auditNote) => {
        setData((d) => ({ ...d, employees: d.employees.map((e) => (e.id === id ? { ...e, ...patch } : e)) }));
        audit({ user: session ? nameOf(data, session.userId) : "Demo", action: "Updated employee", module: "Employees", record: `${id} ${nameOf(data, id)}`, outcome: "Success", details: auditNote });
      },
      deleteEmployee: (id, skipApi = false) => {
        setData((d) => ({
          ...d,
          employees: d.employees.filter((e) => e.id !== id),
          leaves: d.leaves.filter((l) => l.employeeId !== id),
          attendance: d.attendance.filter((a) => a.employeeId !== id),
          documents: d.documents.filter((doc) => doc.ownerId !== id),
          assets: d.assets.map((ast) =>
            ast.assignedTo === id ? { ...ast, assignedTo: null, status: "Available" } : ast
          ),
        }));
        if (!skipApi) {
          fetch(`/api/employees?id=${encodeURIComponent(id)}`, {
            method: "DELETE",
            headers: actorHeaders(session),
          }).catch((err) => {
            console.error("Failed to delete employee on server:", err);
          });
        }
        const empRecord = data.employees.find((x) => x.id === id);
        audit({
          user: session ? nameOf(data, session.userId) : "Admin",
          action: "Deleted employee record",
          module: "Employees",
          record: empRecord ? `${empRecord.name} (${empRecord.id})` : id,
          outcome: "Success",
        });
      },
      addCorrection: (c) => {
        const tempId = `COR-${Date.now()}`;
        setData((d) => ({
          ...d,
          corrections: [
            { ...c, id: tempId, submittedAt: stamp(), status: "Awaiting Manager" },
            ...d.corrections,
          ],
        }));
        audit({
          user: session ? nameOf(data, session.userId) : "Demo",
          action: "Submitted attendance correction",
          module: "Attendance",
          record: `${nameOf(data, c.employeeId)} ${c.date}`,
          outcome: "Success",
        });

        fetch("/api/attendance", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...actorHeaders(session),
          },
          body: JSON.stringify({
            action: "request_correction",
            ...c,
          }),
        })
          .then((res) => (res.ok ? res.json() : null))
          .then((resData) => {
            if (resData?.success && resData.correction?.id) {
              setData((d) => ({
                ...d,
                corrections: d.corrections.map((item) =>
                  item.id === tempId ? resData.correction : item
                ),
              }));
            }
            syncAttendanceAsync(true);
          })
          .catch(() => {});
      },
      decideCorrection: (id, decision, note) => {
        setData((d) => ({
          ...d,
          corrections: d.corrections.map((c) =>
            c.id === id ? { ...c, status: decision, decisionNote: note } : c
          ),
        }));
        const c = data.corrections.find((x) => x.id === id);
        audit({
          user: session ? nameOf(data, session.userId) : "Demo",
          action: `Correction ${decision.toLowerCase()}`,
          module: "Attendance",
          record: c ? `${nameOf(data, c.employeeId)} ${c.date}` : id,
          outcome: "Success",
          reason: note || undefined,
        });

        fetch("/api/attendance", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...actorHeaders(session),
          },
          body: JSON.stringify({
            action: "decide_correction",
            correctionId: id,
            decision,
            note,
          }),
        })
          .then((res) => (res.ok ? res.json() : null))
          .then((resData) => {
            if (resData?.success && Array.isArray(resData.records)) {
              setData((d) => ({ ...d, attendance: resData.records }));
            }
            syncAttendanceAsync(true);
          })
          .catch(() => {});
      },
      confirmAttendance: (recordId) => {
        setData((d) => ({ ...d, attendance: d.attendance.map((r) => (r.id === recordId ? { ...r, confirmation: "Awaiting Manager" } : r)) }));
      },
      advanceAttendance: (recordId, note) => {
        setData((d) => ({
          ...d,
          attendance: d.attendance.map((r) => {
            if (r.id !== recordId) return r;
            const next = r.confirmation === "Awaiting Employee" ? "Awaiting Manager" : r.confirmation === "Awaiting Manager" ? "Awaiting HR" : r.confirmation === "Awaiting HR" ? "Confirmed" : r.confirmation;
            return { ...r, confirmation: next, exception: note ?? r.exception };
          }),
        }));
        const r = data.attendance.find((x) => x.id === recordId);
        if (r) audit({ user: session ? nameOf(data, session.userId) : "Demo", action: "Advanced attendance confirmation", module: "Attendance", record: `${nameOf(data, r.employeeId)} ${r.date}`, outcome: "Success" });
      },
      disputeAttendance: (recordId) => {
        setData((d) => ({ ...d, attendance: d.attendance.map((r) => (r.id === recordId ? { ...r, confirmation: "Disputed" } : r)) }));
      },
      bulkConfirmAttendance: (ids) => {
        const set = new Set(ids);
        setData((d) => ({ ...d, attendance: d.attendance.map((r) => (set.has(r.id) ? { ...r, confirmation: "Confirmed" } : r)) }));
        audit({ user: session ? nameOf(data, session.userId) : "Demo", action: "Bulk confirmed attendance", module: "Attendance", record: `${ids.length} records`, outcome: "Success" });
      },
      lockAttendance: (ids) => {
        const set = new Set(ids);
        setData((d) => ({ ...d, attendance: d.attendance.map((r) => (set.has(r.id) ? { ...r, confirmation: "Locked" } : r)) }));
        audit({ user: session ? nameOf(data, session.userId) : "Demo", action: "Locked attendance period", module: "Attendance", record: `${ids.length} records`, outcome: "Success" });
      },
      setAttendanceRecords,
      addImport: (b) => {
        setData((d) => ({ ...d, imports: [{ ...b, id: `IMP-${d.imports.length + 1}` }, ...d.imports] }));
        audit({ user: session ? nameOf(data, session.userId) : "Demo", action: "Imported punch file", module: "Biometric", record: b.batch, outcome: "Success", details: `${b.received} received, ${b.processed} processed` });
      },
      addDevice: (dev) => {
        setData((d) => ({ ...d, devices: [...d.devices, { ...dev, id: `DEV-${d.devices.length + 1}`, lastSync: "—", status: "Sync Pending" }] }));
        audit({ user: session ? nameOf(data, session.userId) : "Demo", action: "Registered biometric device", module: "Biometric", record: dev.name, outcome: "Success" });
      },
      addMapping: (m) => {
        const dup = data.mappings.some((x) => x.deviceId === m.deviceId && x.biometricId === m.biometricId && x.status === "Active");
        if (dup) return "duplicate";
        setData((d) => ({ ...d, mappings: [...d.mappings, { ...m, id: `MAP-${d.mappings.length + 1}`, status: "Active" }], unmappedIds: d.unmappedIds.filter((u) => u.biometricId !== m.biometricId) }));
        audit({ user: session ? nameOf(data, session.userId) : "Demo", action: "Mapped biometric ID", module: "Biometric", record: `${nameOf(data, m.employeeId)} → ${m.biometricId}`, outcome: "Success" });
        return "ok";
      },
      setBiometricSnapshot,
      addShift: (sh) => {
        const newId = `SH-${Date.now()}`;
        setData((d) => ({ ...d, shifts: [...d.shifts, { ...sh, id: newId }] }));
        audit({ user: session ? nameOf(data, session.userId) : "Demo", action: "Created shift", module: "Attendance", record: sh.name, outcome: "Success" });
        fetch("/api/shifts", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(session ? { "x-user-role": session.role, "x-user-id": session.userId } : {}),
          },
          body: JSON.stringify({ action: "create", id: newId, shift: sh }),
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((resData) => {
            if (resData?.success && Array.isArray(resData.shifts)) {
              setData((d) => ({ ...d, shifts: resData.shifts }));
            }
          })
          .catch(() => {});
      },
      updateShift: (id, patch) => {
        setData((d) => {
          const updatedShifts = d.shifts.map((s) => (s.id === id ? { ...s, ...patch } : s));
          const targetShift = updatedShifts.find((s) => s.id === id);

          // Recalculate attendance records belonging to this shift when timing parameters change
          let updatedAttendance = d.attendance;
          if (targetShift && (patch.start !== undefined || patch.end !== undefined || patch.graceMinutes !== undefined)) {
            const shiftStartMins = parseTimeToMinutes(targetShift.start);
            const grace = targetShift.graceMinutes ?? 10;

            if (shiftStartMins !== null) {
              updatedAttendance = d.attendance.map((rec) => {
                const recShiftId = rec.shiftId || "SH-GEN";
                if (recShiftId !== id && !(id === "SH-GEN" && (recShiftId === "SH-GEN" || recShiftId.includes("GEN")))) {
                  return rec;
                }
                if (!rec.checkIn || ["Leave", "Absent", "Holiday", "Week Off"].includes(rec.status)) {
                  return rec;
                }

                const checkInMins = parseTimeToMinutes(rec.checkIn);
                if (checkInMins === null) return rec;
                const isHalfDay = checkInMins > 12 * 60;
                const lateCutoff = shiftStartMins + grace;
                const isLate = !isHalfDay && checkInMins > lateCutoff;
                const lateMinutes = checkInMins > lateCutoff ? checkInMins - lateCutoff : 0;
                const status = isHalfDay ? "Half Day" : isLate ? "Late" : "Present";

                return {
                  ...rec,
                  lateMinutes,
                  status,
                };
              });
            }
          }

          return {
            ...d,
            shifts: updatedShifts,
            attendance: updatedAttendance,
          };
        });
        const s = data.shifts.find((x) => x.id === id);
        audit({
          user: session ? nameOf(data, session.userId) : "Demo",
          action: "Updated shift",
          module: "Attendance",
          record: patch.name || s?.name || id,
          outcome: "Success",
        });
        fetch("/api/shifts", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(session ? { "x-user-role": session.role, "x-user-id": session.userId } : {}),
          },
          body: JSON.stringify({ action: "update", id, patch }),
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((resData) => {
            if (resData?.success && Array.isArray(resData.shifts)) {
              setData((d) => ({ ...d, shifts: resData.shifts }));
            }
          })
          .catch(() => {});
      },
      deleteShift: (id) => {
        if (id === "SH-GEN") return;
        const s = data.shifts.find((x) => x.id === id);
        setData((d) => ({
          ...d,
          shifts: d.shifts.filter((x) => x.id !== id),
        }));
        audit({
          user: session ? nameOf(data, session.userId) : "Demo",
          action: "Deleted shift",
          module: "Attendance",
          record: s?.name || id,
          outcome: "Success",
        });
        fetch("/api/shifts", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(session ? { "x-user-role": session.role, "x-user-id": session.userId } : {}),
          },
          body: JSON.stringify({ action: "delete", id }),
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((resData) => {
            if (resData?.success && Array.isArray(resData.shifts)) {
              setData((d) => ({ ...d, shifts: resData.shifts }));
            }
          })
          .catch(() => {});
      },
      addHoliday: async (h) => {
        if (session?.role !== "super_admin" && session?.role !== "hr_admin") {
          return { ok: false, error: "Only Super Admin or HR Admin can add holidays." };
        }
        try {
          const res = await fetch("/api/holidays", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              ...(session ? { "x-user-role": session.role, "x-user-id": session.userId, "x-user-name": nameOf(data, session.userId) } : {}),
            },
            body: JSON.stringify(h),
          });
          const resData = await res.json().catch(() => null);
          if (!res.ok || !resData?.success) {
            return { ok: false, error: resData?.error || "Failed to add holiday." };
          }
          await syncHolidaysAsync(true);
          syncNotificationsAsync(true).catch(() => {});
          audit({ user: session ? nameOf(data, session.userId) : "Admin", action: "Added company holiday", module: "Holidays", record: h.name, outcome: "Success" });
          return { ok: true };
        } catch {
          return { ok: false, error: "Network error while saving holiday." };
        }
      },
      deleteHoliday: async (id) => {
        if (session?.role !== "super_admin" && session?.role !== "hr_admin") {
          return { ok: false, error: "Only Super Admin or HR Admin can remove holidays." };
        }
        try {
          const res = await fetch(`/api/holidays?id=${encodeURIComponent(id)}`, {
            method: "DELETE",
            headers: session ? { "x-user-role": session.role, "x-user-id": session.userId, "x-user-name": nameOf(data, session.userId) } : undefined,
          });
          const resData = await res.json().catch(() => null);
          if (!res.ok || !resData?.success) {
            return { ok: false, error: resData?.error || "Failed to delete holiday." };
          }
          await syncHolidaysAsync(true);
          audit({ user: session ? nameOf(data, session.userId) : "Admin", action: "Removed company holiday", module: "Holidays", record: id, outcome: "Success" });
          return { ok: true };
        } catch {
          return { ok: false, error: "Network error while deleting holiday." };
        }
      },
      applyLeave: async (l) => {
        const tempId = `LV-${Date.now()}`;
        const newLeave: LeaveRequest = {
          ...l,
          id: tempId,
          status: "Submitted",
          timeline: [{ stage: "Submitted", actor: l.employeeId, at: l.startDate }],
        };
        setData((d) => ({
          ...d,
          leaves: [newLeave, ...d.leaves],
        }));

        try {
          const res = await fetch("/api/leave", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              ...actorHeaders(session),
            },
            body: JSON.stringify(l),
          });
          const resData = await res.json().catch(() => null);
          if (!res.ok || !resData?.success) {
            setData((d) => ({ ...d, leaves: d.leaves.filter((x) => x.id !== tempId) }));
            return { ok: false, error: resData?.error || "Failed to submit application." };
          }
          if (resData.leave) {
            setData((d) => ({
              ...d,
              leaves: d.leaves.map((item) =>
                item.id === tempId ? { ...item, ...resData.leave, id: resData.leave.id } : item
              ),
            }));
          }
          audit({
            user: session ? nameOf(data, session.userId) : "Demo",
            action: resData.autoApproved ? "Auto-Approved Week Off" : "Applied for leave",
            module: "Leave",
            record: `${nameOf(data, l.employeeId)} ${l.type}`,
            outcome: "Success",
          });
          await Promise.all([
            fetchLeavesAsync(true),
            ...(resData.autoApproved ? [syncAttendanceAsync(true)] : []),
          ]);
          return { ok: true, autoApproved: Boolean(resData.autoApproved) };
        } catch (err: any) {
          return { ok: false, error: err?.message || "Network error submitting request." };
        }
      },
      decideLeave: (id, decision, note) => {
        const stampTime = stamp();
        setData((d) => ({
          ...d,
          leaves: d.leaves.map((l) =>
            l.id === id
              ? {
                  ...l,
                  status: decision,
                  decisionNote: note,
                  reviewedBy: session ? nameOf(d, session.userId) : "Admin",
                  reviewedAt: stampTime,
                  timeline: [
                    ...l.timeline,
                    {
                      stage: decision,
                      actor: session ? nameOf(d, session.userId) : "Admin",
                      at: stampTime,
                      note,
                    },
                  ],
                }
              : l,
          ),
        }));
        const l = data.leaves.find((x) => x.id === id);
        audit({
          user: session ? nameOf(data, session.userId) : "Demo",
          action: `Leave ${decision.toLowerCase()}`,
          module: "Leave",
          record: l ? `${nameOf(data, l.employeeId)} ${l.type}` : id,
          outcome: "Success",
          reason: decision === "Rejected" ? note : undefined,
        });

        // Immediately persist decision to backend MongoDB Atlas
        fetch("/api/leave", {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            ...actorHeaders(session),
          },
          body: JSON.stringify({ leaveId: id, decision, note }),
        })
          .then(() => Promise.all([fetchLeavesAsync(true), syncAttendanceAsync(true)]))
          .catch((err) => {
            console.error("Failed to persist leave decision:", err);
          });
      },
      deleteLeave: (id) => {
        setData((d) => ({
          ...d,
          leaves: d.leaves.filter((l) => l.id !== id && (l as any)._id !== id),
        }));
        fetch(`/api/leave?id=${encodeURIComponent(id)}`, {
          method: "DELETE",
          headers: actorHeaders(session),
        })
          .then(() => fetchLeavesAsync(true))
          .catch((err) => {
            console.error("Failed to delete leave on server:", err);
          });
        const l = data.leaves.find((x) => x.id === id);
        audit({
          user: session ? nameOf(data, session.userId) : "Admin",
          action: "Deleted leave request",
          module: "Leave",
          record: l ? `${nameOf(data, l.employeeId)} ${l.type}` : id,
          outcome: "Success",
        });
      },
      refreshLeaves: fetchLeavesAsync,
      setLeaveRecords,
      refreshCompOffs: fetchCompOffsAsync,
      requestCompOff: async (payload) => {
        try {
          const res = await fetch("/api/comp-off", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              ...actorHeaders(session),
            },
            body: JSON.stringify(payload),
          });
          const resData = await res.json().catch(() => null);
          if (!res.ok || !resData?.success) {
            return { ok: false, error: resData?.error || "Failed to request Comp-Off." };
          }
          await fetchCompOffsAsync(true);
          audit({
            user: session ? nameOf(data, session.userId) : "Employee",
            action: "Requested Comp-Off credit",
            module: "Leave",
            record: `${payload.workedDate} (+${payload.days}d)`,
            outcome: "Success",
          });
          return { ok: true, request: resData.request };
        } catch (err: any) {
          return { ok: false, error: err?.message || "Network error requesting Comp-Off." };
        }
      },
      decideCompOff: async (id, decision, note) => {
        try {
          const res = await fetch("/api/comp-off", {
            method: "PATCH",
            headers: {
              "Content-Type": "application/json",
              ...actorHeaders(session),
            },
            body: JSON.stringify({ id, decision, note }),
          });
          const resData = await res.json().catch(() => null);
          if (!res.ok || !resData?.success) {
            return { ok: false, error: resData?.error || `Failed to ${decision.toLowerCase()} Comp-Off.` };
          }
          await Promise.all([fetchCompOffsAsync(true), fetchLeavesAsync(true)]);
          audit({
            user: session ? nameOf(data, session.userId) : "Admin",
            action: `Comp-Off ${decision}`,
            module: "Leave",
            record: id,
            outcome: "Success",
            details: note,
          });
          return { ok: true };
        } catch (err: any) {
          return { ok: false, error: err?.message || "Network error updating Comp-Off." };
        }
      },
      createPayrollRun: (period) => {
        const eligible = data.employees.filter((e) => e.status !== "Inactive" && e.status !== "Resigned");
        const gross = eligible.reduce((s, e) => s + e.monthlyGross, 0);
        const ded = Math.round(gross * 0.13);
        setData((d) => ({
          ...d,
          payrollRuns: [
            { id: `PR-${period}`, period, status: "Draft", headcount: eligible.length, gross, employeeDeductions: ded, employerContributions: 0, net: gross - ded, createdAt: stamp() },
            ...d.payrollRuns,
          ],
        }));
        audit({ user: session ? nameOf(data, session.userId) : "Demo", action: "Created payroll run", module: "Payroll", record: `PR-${period}`, outcome: "Success" });
      },
      advancePayroll: (id, to, by, note) => {
        setData((d) => ({
          ...d,
          payrollRuns: d.payrollRuns.map((p) =>
            p.id === id ? { ...p, status: to, approvedBy: to === "Approved" ? by : p.approvedBy, lockedBy: to === "Locked" ? by : p.lockedBy, paidAt: to === "Payment Recorded" ? stamp() : p.paidAt } : p,
          ),
        }));
        audit({ user: by, action: `Payroll moved to ${to}`, module: "Payroll", record: id, outcome: "Success", details: note });
      },
      reopenPayroll: (id, reason) => {
        setData((d) => ({ ...d, payrollRuns: d.payrollRuns.map((p) => (p.id === id ? { ...p, status: "Calculated" } : p)) }));
        audit({ user: session ? nameOf(data, session.userId) : "Demo", action: "Reopened payroll", module: "Payroll", record: id, outcome: "Success", reason });
      },
      addReimbursement: (r) => {
        setData((d) => ({ ...d, reimbursements: [{ ...r, id: `RMB-${d.reimbursements.length + 1}` }, ...d.reimbursements] }));
        audit({ user: session ? nameOf(data, session.userId) : "Demo", action: "Submitted reimbursement claim", module: "Payroll", record: `${nameOf(data, r.employeeId)} ₹${r.amount}`, outcome: "Success" });
      },
      decideReimbursement: (id, status, note) => {
        setData((d) => ({
          ...d,
          reimbursements: d.reimbursements.map((r) => (r.id === id ? { ...r, status, note: note ?? r.note } : r)),
        }));
        const r = data.reimbursements.find((x) => x.id === id);
        audit({ user: session ? nameOf(data, session.userId) : "Demo", action: `Reimbursement ${status.toLowerCase()}`, module: "Payroll", record: r ? `${nameOf(data, r.employeeId)} ₹${r.amount}` : id, outcome: "Success", details: note });
      },
      addDocument: async (doc) => {
        const isApprover = session?.role === "super_admin" || session?.role === "hr_admin";
        const targetOwnerId = isApprover ? doc.ownerId : session?.employeeId || session?.userId || doc.ownerId;
        if (!targetOwnerId) {
          return { ok: false, error: "Document must be attached to an employee." };
        }
        try {
          const res = await fetch("/api/documents", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              title: doc.name,
              category: doc.category,
              employeeId: targetOwnerId,
              fileUrl: doc.fileUrl,
              fileSize: doc.size,
              fileType: doc.fileType,
              docNumber: doc.docNumber,
              confidentiality: doc.confidentiality,
              issueDate: doc.issueDate,
              expiryDate: doc.expiresAt,
              notes: doc.notes,
            }),
          });
          const resData = await res.json().catch(() => null);
          if (!res.ok || !resData?.success) {
            return { ok: false, error: resData?.error || "Failed to upload document." };
          }

          const mapped = mapApiDocument(resData.document);
          if (mapped) {
            setData((d) => ({ ...d, documents: [mapped, ...d.documents.filter((x) => x.id !== mapped.id)] }));
            if (mapped.status === "Pending Verification") {
              setPendingDocumentsCount((c) => c + 1);
            }
          }
          syncDocumentsAsync(true, true).catch(() => {});

          audit({
            user: session ? nameOf(data, session.userId) : "Demo",
            action: isApprover ? "Uploaded employee document" : "Submitted document for HR approval",
            module: "Documents",
            record: `${doc.name} (${nameOf(data, targetOwnerId)})`,
            outcome: "Success",
          });
          return { ok: true, status: mapped?.status || (isApprover ? "Verified" : "Pending Verification") };
        } catch {
          return { ok: false, error: "Network error while uploading document." };
        }
      },
      decideDocument: async (id, status) => {
        if (session?.role !== "super_admin" && session?.role !== "hr_admin") return;
        const reviewer = session ? nameOf(data, session.userId) : "HR Admin";
        setData((d) => ({
          ...d,
          documents: d.documents.map((x) => (x.id === id ? { ...x, status, verifiedBy: reviewer } : x)),
        }));
        try {
          await fetch("/api/documents", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              docId: id,
              action: status === "Verified" ? "approve" : "reject",
            }),
          });
          await syncDocumentsAsync(true, true);
        } catch {}
        const doc = data.documents.find((x) => x.id === id);
        audit({
          user: reviewer,
          action: `Document ${status === "Verified" ? "verified" : "rejected"}`,
          module: "Documents",
          record: doc?.name ?? id,
          outcome: "Success",
        });
      },
      acceptOnboardingLetter: async (id, signatureName) => {
        try {
          const res = await fetch("/api/documents", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              docId: id,
              action: "accept_letter",
              agreedToAllTerms: true,
              signatureName,
            }),
          });
          const resData = await res.json().catch(() => null);
          if (!res.ok || !resData?.success) {
            return { ok: false, error: resData?.error || "Failed to confirm letter terms." };
          }
          const updated = mapApiDocument(resData.document);
          if (updated) {
            setData((d) => ({
              ...d,
              documents: d.documents.map((x) => (x.id === id || x.id === updated.id ? updated : x)),
            }));
          }
          await Promise.all([syncDocumentsAsync(true, true), syncNotificationsAsync(true)]);
          return { ok: true };
        } catch {
          return { ok: false, error: "Network error while confirming letter terms." };
        }
      },
      generateOnboardingLetters: async (employeeId) => {
        try {
          const res = await fetch("/api/documents", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "generate_onboarding_letters",
              employeeId,
            }),
          });
          const resData = await res.json().catch(() => null);
          if (!res.ok || !resData?.success) {
            return { ok: false, error: resData?.error || "Failed to generate letters." };
          }
          await syncDocumentsAsync(true, true);
          return { ok: true, created: resData.created ?? 0 };
        } catch {
          return { ok: false, error: "Network error while generating onboarding letters." };
        }
      },
      addMail: (m) => {
        const n = data.mail.length + 1;
        const refNo = `${m.direction === "Incoming" ? "IN" : "OUT"}-${new Date().getFullYear()}-${String(141 + n).padStart(4, "0")}`;
        const newMailEntry: MailEntry = {
          ...m,
          channel: m.channel ?? "Physical",
          id: `ML-${n}`,
          refNo,
          timeline: [{ at: stamp(), event: m.direction === "Incoming" ? "Received and registered" : "Dispatched", by: session ? nameOf(data, session.userId) : "Admin" }],
        };
        setData((d) => ({ ...d, mail: [newMailEntry, ...d.mail] }));
        fetch("/api/mail", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            direction: m.direction,
            channel: m.channel === "Email" ? "Email" : "Physical Courier",
            sender: m.sender,
            recipient: m.recipient,
            subject: m.subject,
            department: m.department,
            priority: m.priority,
            trackingNumber: m.trackingNo,
            notes: m.notes,
            ownerId: m.ownerId,
            followUpAt: m.followUpAt,
          }),
        }).catch(() => {});
        audit({ user: session ? nameOf(data, session.userId) : "Admin", action: `Registered ${m.direction.toLowerCase()} mail`, module: "Mail Log", record: refNo, outcome: "Success" });
      },
      updateMail: (id, patch, event) => {
        setData((d) => ({
          ...d,
          mail: d.mail.map((m) => (m.id === id ? { ...m, ...patch, timeline: event ? [...m.timeline, { at: stamp(), event, by: session ? nameOf(d, session.userId) : "Admin" }] : m.timeline } : m)),
        }));
        fetch("/api/mail", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id, patch, event }),
        }).catch(() => {});
      },
      setMailRecords,
      setGmail: (connected) => {
        setData((d) => ({
          ...d,
          gmail: { ...d.gmail, connected, lastSync: connected ? stamp() : d.gmail.lastSync, logs: [{ at: stamp(), event: connected ? "Connected (demo authorization)" : "Disconnected", status: "Success" as const }, ...d.gmail.logs] },
        }));
        audit({ user: session ? nameOf(data, session.userId) : "Demo", action: connected ? "Connected Gmail (demo)" : "Disconnected Gmail", module: "Mail Log", record: "Gmail integration", outcome: "Success" });
      },
      notify: (n) => {
        const notifId = `N-${Date.now()}`;
        setData((d) => ({ ...d, notifications: [{ ...n, id: notifId, timestamp: stamp(), read: false }, ...d.notifications] }));
        fetch("/api/notifications", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: n.title,
            message: n.description,
            description: n.description,
            category: n.category,
            priority: n.priority,
            link: n.link,
            isAnnouncement: false,
          }),
        }).catch(() => {});
      },
      markRead: (id) => {
        setData((d) => ({ ...d, notifications: d.notifications.map((n) => (n.id === id ? { ...n, read: true } : n)) }));
        fetch("/api/notifications", {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            "x-user-id": session?.userId || session?.employeeId || "",
          },
          body: JSON.stringify({ id }),
        }).catch(() => {});
      },
      markAllRead: () => {
        setData((d) => ({ ...d, notifications: d.notifications.map((n) => ({ ...n, read: true })) }));
        fetch("/api/notifications", {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            "x-user-id": session?.userId || session?.employeeId || "",
          },
          body: JSON.stringify({ markAllRead: true }),
        }).catch(() => {});
      },
      clearNotifications: () => setData((d) => ({ ...d, notifications: [] })),
      addAnnouncement: (a) => {
        const id = `AN-${Date.now()}`;
        const newAnn: Announcement = { ...a, id };
        setData((d) => ({
          ...d,
          announcements: [newAnn, ...d.announcements],
          notifications: [
            {
              id: `NT-ANN-${id}`,
              category: "Announcements",
              title: a.title,
              description: a.message,
              timestamp: a.publishAt,
              read: false,
              priority: a.priority,
              link: "/notifications",
            },
            ...d.notifications,
          ],
        }));

        fetch("/api/notifications", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-user-role": session?.role || "super_admin",
            "x-user-id": session?.userId || "ADM-001",
          },
          body: JSON.stringify({
            id,
            title: a.title,
            message: a.message,
            description: a.message,
            category: "Announcements",
            audience: a.audience,
            scope: a.scope,
            priority: a.priority,
            publishAt: a.publishAt,
            expiresAt: a.expiresAt,
            isAnnouncement: true,
          }),
        })
          .then(() => syncNotificationsAsync())
          .catch((err) => console.error("Failed to save announcement to server:", err));

        audit({ user: session ? nameOf(data, session.userId) : "Admin", action: "Published announcement", module: "Notifications", record: a.title, outcome: "Success" });
      },
      deleteAnnouncement: (id) => {
        setData((d) => ({
          ...d,
          announcements: d.announcements.filter((a) => a.id !== id),
          notifications: d.notifications.filter((n) => n.id !== `NT-ANN-${id}` && n.id !== id),
        }));

        fetch(`/api/notifications?id=${encodeURIComponent(id)}`, {
          method: "DELETE",
          headers: {
            "x-user-role": session?.role || "super_admin",
            "x-user-id": session?.userId || "ADM-001",
          },
        })
          .then(() => syncNotificationsAsync())
          .catch((err) => console.error("Failed to delete announcement on server:", err));

        audit({ user: session ? nameOf(data, session.userId) : "Admin", action: "Deleted announcement", module: "Notifications", record: id, outcome: "Success" });
      },
      addAsset: async (a) => {
        if (session?.role !== "super_admin" && session?.role !== "hr_admin") {
          return { ok: false, error: "Only HR Admin or Super Admin can add or assign assets." };
        }
        try {
          const res = await fetch("/api/assets", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "create_asset",
              name: a.name,
              category: a.category,
              brandModel: a.brandModel,
              serialNumber: a.serial,
              assetTag: a.assetTag,
              branch: a.branch,
              vendor: a.vendor,
              invoiceNo: a.invoiceNo,
              purchaseDate: a.purchaseDate,
              purchaseValue: a.purchaseValue,
              warrantyExpiry: a.warrantyExpiry,
              condition: a.condition,
              specs: a.specs,
              notes: a.notes,
              employeeId: a.assignedTo || "none",
            }),
          });
          const resData = await res.json().catch(() => null);
          if (!res.ok || !resData?.success) {
            return { ok: false, error: resData?.error || "Failed to register asset." };
          }
          if (resData.asset) {
            const mapped = mapApiAsset(resData.asset);
            setData((d) => ({ ...d, assets: [mapped, ...d.assets.filter((x) => x.id !== mapped.id)] }));
          } else {
            await syncAssetsAsync(true);
          }
          audit({ user: session ? nameOf(data, session.userId) : "Admin", action: "Added asset", module: "Assets", record: a.name, outcome: "Success" });
          return { ok: true };
        } catch {
          return { ok: false, error: "Network error while saving asset." };
        }
      },
      issueAsset: async (id, employeeId, note) => {
        if (session?.role !== "super_admin" && session?.role !== "hr_admin") {
          return { ok: false, error: "Only HR Admin or Super Admin can assign assets." };
        }
        try {
          const res = await fetch("/api/assets", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "issue_asset",
              assetId: id,
              employeeId,
              note,
            }),
          });
          const resData = await res.json().catch(() => null);
          if (!res.ok || !resData?.success) {
            return { ok: false, error: resData?.error || "Failed to assign asset." };
          }
          await syncAssetsAsync(true);
          audit({
            user: session ? nameOf(data, session.userId) : "Admin",
            action: "Assigned asset (Pending employee approval)",
            module: "Assets",
            record: `${id} → ${nameOf(data, employeeId)}`,
            outcome: "Success",
          });
          return { ok: true };
        } catch {
          return { ok: false, error: "Network error while assigning asset." };
        }
      },
      returnAsset: async (id, condition, note) => {
        if (session?.role !== "super_admin" && session?.role !== "hr_admin") {
          return { ok: false, error: "Only HR Admin or Super Admin can mark assets returned." };
        }
        try {
          const res = await fetch("/api/assets", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "return_asset",
              assetId: id,
              condition,
              note,
            }),
          });
          const resData = await res.json().catch(() => null);
          if (!res.ok || !resData?.success) {
            return { ok: false, error: resData?.error || "Failed to return asset." };
          }
          await syncAssetsAsync(true);
          audit({ user: session ? nameOf(data, session.userId) : "Admin", action: "Returned asset", module: "Assets", record: id, outcome: "Success" });
          return { ok: true };
        } catch {
          return { ok: false, error: "Network error while returning asset." };
        }
      },
      acceptAsset: async (id, signatureName) => {
        try {
          const res = await fetch("/api/assets", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "accept_asset",
              assetId: id,
              agreedToAllTerms: true,
              signatureName,
            }),
          });
          const resData = await res.json().catch(() => null);
          if (!res.ok || !resData?.success) {
            return { ok: false, error: resData?.error || "Failed to approve asset." };
          }
          await syncAssetsAsync(true);
          audit({
            user: session ? nameOf(data, session.userId) : "Employee",
            action: "Approved asset & accepted GVK terms",
            module: "Assets",
            record: id,
            outcome: "Success",
          });
          return { ok: true };
        } catch {
          return { ok: false, error: "Network error while approving asset." };
        }
      },
      declineAsset: async (id, reason) => {
        try {
          const res = await fetch("/api/assets", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "decline_asset",
              assetId: id,
              reason,
            }),
          });
          const resData = await res.json().catch(() => null);
          if (!res.ok || !resData?.success) {
            return { ok: false, error: resData?.error || "Failed to decline asset." };
          }
          await syncAssetsAsync(true);
          audit({
            user: session ? nameOf(data, session.userId) : "Employee",
            action: "Declined asset assignment",
            module: "Assets",
            record: `${id} (${reason})`,
            outcome: "Failure",
          });
          return { ok: true };
        } catch {
          return { ok: false, error: "Network error while declining asset." };
        }
      },
      addGoal: (g) => {
        setData((d) => ({ ...d, goals: [{ ...g, id: `G-${d.goals.length + 1}` }, ...d.goals] }));
        audit({ user: session ? nameOf(data, session.userId) : "Demo", action: "Created goal", module: "Performance", record: g.title, outcome: "Success" });
      },
      updateGoal: (id, patch) => {
        setData((d) => ({ ...d, goals: d.goals.map((g) => (g.id === id ? { ...g, ...patch } : g)) }));
      },
      advanceReview: (id, patch, next) => {
        setData((d) => ({ ...d, reviews: d.reviews.map((r) => (r.id === id ? { ...r, ...patch, stage: next } : r)) }));
        const r = data.reviews.find((x) => x.id === id);
        audit({ user: session ? nameOf(data, session.userId) : "Demo", action: "Updated review", module: "Performance", record: `${nameOf(data, r?.employeeId ?? "")} → ${next}`, outcome: "Success" });
      },
      addOnboardingTaskUpdate: (taskId, status) => {
        setData((d) => ({ ...d, onboardingTasks: d.onboardingTasks.map((t) => (t.id === taskId ? { ...t, status } : t)) }));
      },
      addOnboardingTask: (t) => {
        setData((d) => ({
          ...d,
          onboardingTasks: [
            { ...t, id: `TSK-${d.onboardingTasks.length + 1}` },
            ...d.onboardingTasks,
          ],
        }));
        audit({ user: session ? nameOf(data, session.userId) : "Demo", action: "Created onboarding task", module: "Onboarding", record: t.task, outcome: "Success" });
      },
      addJoiner: (j) => {
        setData((d) => ({
          ...d,
          joiners: [
            {
              ...j,
              id: `JNR-${d.joiners.length + 1}`,
              checklistCompletion: j.checklistCompletion ?? 15,
            },
            ...d.joiners,
          ],
        }));
        audit({ user: session ? nameOf(data, session.userId) : "Demo", action: "Scheduled upcoming joiner", module: "Onboarding", record: j.name, outcome: "Success" });
      },
      refreshResignations: syncResignationsAsync,
      addResignation: async (r) => {
        try {
          const res = await fetch("/api/resignations", {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              ...actorHeaders(session),
            },
            body: JSON.stringify(r),
          });
          const resData = await res.json().catch(() => null);
          if (!res.ok || !resData?.success) {
            return { ok: false, error: resData?.error || "Failed to submit resignation request." };
          }
          const created = resData.resignation as Resignation;
          setData((d) => ({
            ...d,
            resignations: [created, ...d.resignations.filter((x) => x.id !== created.id)],
            employees: d.employees.map((e) =>
              e.id === created.employeeId ? { ...e, status: "On Notice" } : e
            ),
          }));
          Promise.all([
            syncResignationsAsync(true),
            syncEmployeesAsync(true),
            syncNotificationsAsync(true),
          ]).catch(() => {});
          audit({
            user: session ? nameOf(data, session.userId) : "Demo",
            action: "Submitted resignation request",
            module: "Onboarding",
            record: nameOf(data, r.employeeId),
            outcome: "Success",
          });
          return { ok: true, resignation: created };
        } catch (err: any) {
          return { ok: false, error: err?.message || "Failed to submit resignation request." };
        }
      },
      decideResignation: async (id, decision, reason) => {
        try {
          const res = await fetch("/api/resignations", {
            method: "PATCH",
            headers: {
              "Content-Type": "application/json",
              ...actorHeaders(session),
            },
            body: JSON.stringify({
              id,
              action: decision === "approve" ? "approve_hr" : "reject_hr",
              reason,
            }),
          });
          const resData = await res.json().catch(() => null);
          if (!res.ok || !resData?.success) {
            return { ok: false, error: resData?.error || "Failed to process resignation decision." };
          }
          const updated = resData.resignation as Resignation;
          setData((d) => ({
            ...d,
            resignations: d.resignations.map((x) => (x.id === updated.id ? updated : x)),
            employees: d.employees.map((e) =>
              e.id === updated.employeeId
                ? { ...e, status: decision === "approve" ? "Resigned" : "Active" }
                : e
            ),
          }));
          await Promise.all([
            syncResignationsAsync(true),
            syncEmployeesAsync(true),
            syncDocumentsAsync(true, true),
            syncNotificationsAsync(true),
          ]);
          audit({
            user: session ? nameOf(data, session.userId) : "HR Admin",
            action:
              decision === "approve"
                ? "Approved resignation & issued HR-verified Experience Letter"
                : "Rejected resignation request",
            module: "Onboarding",
            record: nameOf(data, updated.employeeId),
            outcome: "Success",
          });
          return {
            ok: true,
            resignation: updated,
            experienceLetterDocId: resData.experienceLetterDocId,
          };
        } catch (err: any) {
          return { ok: false, error: err?.message || "Failed to process resignation decision." };
        }
      },
      addUser: (u) => {
        setData((d) => ({ ...d, users: [...d.users, { ...u, id: `U-${d.users.length + 1}`, lastActivity: "—" }] }));
        audit({ user: session ? nameOf(data, session.userId) : "Demo", action: "Invited user", module: "Administration", record: u.email, outcome: "Success" });
      },
      updateUser: (id, patch) => {
        setData((d) => ({ ...d, users: d.users.map((u) => (u.id === id ? { ...u, ...patch } : u)) }));
        const u = data.users.find((x) => x.id === id);
        audit({ user: session ? nameOf(data, session.userId) : "Demo", action: "Updated user", module: "Administration", record: u?.email ?? id, outcome: "Success" });
      },
      setPermission: (module, role, action, value) => {
        setData((d) => {
          const permissions = { ...d.permissions };
          permissions[module] = { ...permissions[module], [role]: { ...permissions[module]?.[role], [action]: value } } as typeof permissions[string];
          return { ...d, permissions };
        });
        audit({ user: session ? nameOf(data, session.userId) : "Demo", action: "Changed permission", module: "Administration", record: `${module} / ${role} / ${action}`, outcome: "Success", newValue: value ? "Allowed" : "Denied" });
      },
    };
    return s;
  }, [data, session, prefs, hydrated, attendanceSynced, pendingDocumentsCount, syncEmployeesAsync, syncAttendanceAsync, setAttendanceRecords, setPref, setBiometricSnapshot, setLeaveRecords, setMailRecords, syncDocumentsAsync, syncAssetsAsync, syncHolidaysAsync, syncResignationsAsync, syncNotificationsAsync, fetchLeavesAsync, fetchCompOffsAsync, fetchMonthlyConfirmationsAsync, syncShiftsAsync, actorHeaders]);

  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}

function nameOf(d: AppState, id: string) {
  return d.employees.find((e) => e.id === id)?.name ?? id;
}

export function useStore(): Store {
  const s = useContext(Ctx);
  if (!s) throw new Error("useStore outside StoreProvider");
  return s;
}

export function useOptionalStore(): Store | null {
  return useContext(Ctx);
}
