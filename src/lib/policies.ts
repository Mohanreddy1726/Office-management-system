import type { AttendanceRecord, Employee, Holiday, LeavePolicy, LeaveRequest } from "@/lib/data/types";

/**
 * Official GVK Edutech Pvt. Ltd. HR, Attendance, Leave & Login Policies
 * Derived from Appointment Letter Annexures A, B & C.
 */
export const GVK_POLICY = {
  companyName: "GVK Edutech Pvt. Ltd.",
  shiftStart: "10:00",
  shiftEnd: "18:30",
  shiftLabel: "10:00 AM – 6:30 PM",
  graceMinutes: 10, // Up to 10:10 AM
  graceMonthlyLimit: 3, // Accepted for 3 logins in a month
  lateNoonCutoffMinutes: 12 * 60, // 12:00 noon
  lateLoginsPerLop: 0, // Automatic 3 late logins = LOP disabled in payroll
  publicHolidaysPerYear: 12,
  monthlyHolidaysPerMonth: 1, // 1 day off per month apart from Sundays & public holidays
  firstYearMonthlyLeaveCap: 1,
  confirmedAnnualLeaveEntitlement: 10,
  confirmedMonthlyLeaveCapFirst11Months: 1,
  carryForwardPermitted: false,
  advanceApprovalDays: 1, // At least 1 day in advance unless accident/demise
  abandonmentConsecutiveDays: 5, // 5 consecutive calendar days absent/overstay
  maxMonthlyLopDays: 15, // Cannot exceed 15 days except maternity or personal medical emergency
  salaryDiscussionMonth: "December",
} as const;

export const GVK_ASSET_TERMS_VERSION = "GVK-ANNEXURE-A-V1";

export interface AssetTermClause {
  id: string;
  section: string;
  title: string;
  text: string;
}

/**
 * Official Company Asset Custody Terms & Conditions derived verbatim from
 * GVK Edutech Pvt. Ltd. Appointment Letter (Annexure A).
 */
export const GVK_ASSET_TERMS: AssetTermClause[] = [
  {
    id: "safe_custody",
    section: "Annexure A · Section VI (Company's Belongings)",
    title: "Safe Maintenance & Damage Repair Liability",
    text: "I am responsible for safely maintaining the Company's belongings issued for my duties (official phone, laptop, camera equipment, desktops, and office belongings). The cost of repairing any damage caused by me to such assets will be borne by me.",
  },
  {
    id: "official_phone",
    section: "Annexure A · Section IV (Usage of Personal Phone)",
    title: "Official Device & Communication Compliance",
    text: "I will not use my personal phone during official hours or use it to interact with the Company's clients or students at any stage, and will use the official phone/device issued by the Company to discharge my duties.",
  },
  {
    id: "confidentiality",
    section: "Annexure A · Section V (Confidentiality)",
    title: "Company Data, Methods & Client Confidentiality",
    text: "I will maintain complete confidentiality of the Company's methods, client list, database, training methods, pricing, and marketing strategies stored or accessed on Company assets, and will never disclose or use them for personal or external benefit.",
  },
  {
    id: "relieving_return",
    section: "Annexure A · Section II.b (Resignation & Relieving)",
    title: "Mandatory Return Upon Resignation / Separation",
    text: "All Company assets, accessories, and data issued to me must be returned in good working condition prior to separation. Resignation clearance and relieving letter are effective only upon full asset handover and management acceptance.",
  },
  {
    id: "breach_jurisdiction",
    section: "Annexure A · Sections VII & VIII (Breach & Jurisdiction)",
    title: "Breach Recovery & Hyderabad Jurisdiction",
    text: "Any wilful breach, misconduct, fraud, or dishonesty involving Company assets invites immediate termination without notice or payment in lieu and financial compensation recovery, governed by the laws of India under the Courts of Hyderabad.",
  },
];

export const EXTENUATING_CATEGORIES = [
  "Accident / Medical Emergency",
  "Bereavement / Demise",
  "Emergency",
] as const;

export const GVK_LEAVE_POLICIES: LeavePolicy[] = [
  {
    id: "LP-1",
    type: "Emergency Leave",
    annualEntitlement: 12,
    accrual: "1 leave earned per month (1st Year: max 1/month, additional = LOP · Confirmed: 10 leaves / 12 months, max 1/month for first 11 months; balance in 12th month or encashed)",
    carryForwardCap: 0,
    expiry: "Carry forward is NOT permitted. Confirmed 12th-month balance may be availed or encashed.",
    halfDayEligible: true,
    negativeBalance: false,
    eligibility: "All employees; must be approved at least 1 day in advance by Regional Director / Operations Head (except accident/demise).",
  },
  {
    id: "LP-2",
    type: "Comp-Off",
    annualEntitlement: 0,
    accrual: "Earned when required to attend office on a Holiday/Sunday with prior approval from Regional Director / Operations Head.",
    carryForwardCap: 0,
    expiry: "Avail as Comp-Off (approved by RD/Ops Head) or encash at 1 day's Gross Salary in that month's payroll.",
    halfDayEligible: false,
    negativeBalance: false,
    eligibility: "Employees with prior-approved holiday/off-day attendance.",
  },
];

export interface WeekOffPolicyInfo {
  mode: "fixed" | "flexible";
  defaultDay: string | null;
  isTelecaller: boolean;
  label: string;
  description: string;
}

/**
 * Resolves an employee's Paid Week Off policy:
 * - Digital & Business Development (BDE) / Operations default to fixed Sunday paid week off.
 * - Telecallers have a flexible employee-choice week off (apply for chosen weekday, auto-approved).
 */
export function getEmployeeWeekOffPolicy(emp?: {
  department?: string;
  designation?: string;
  weekOffType?: string;
  weekOffDay?: string;
}): WeekOffPolicyInfo {
  const dept = (emp?.department || "").toLowerCase().trim();
  const desig = (emp?.designation || "").toLowerCase().trim();
  const inferredTelecaller =
    dept.includes("telecaller") || desig.includes("telecaller") || desig.includes("caller");

  if (emp?.weekOffType === "flexible" || (!emp?.weekOffType && inferredTelecaller)) {
    return {
      mode: "flexible",
      defaultDay: null,
      isTelecaller: true,
      label: "Employee Choice Week Off (Auto-Approved)",
      description: "Apply for your preferred weekday off — automatically approved upon submission.",
    };
  }

  const day = (emp?.weekOffDay && emp.weekOffDay.trim()) || "Sunday";
  return {
    mode: "fixed",
    defaultDay: day,
    isTelecaller: false,
    label: `${day} (Default Paid Week Off)`,
    description: `${day} is the default paid weekly off for this department.`,
  };
}

export interface EmployeeLeaveSummary {
  year: string;
  monthlyRate: number;
  leavesEarned: number;
  leavesUsed: number;
  totalRemaining: number;
  usedThisMonth: number;
  availableThisMonth: number;
  compOffRemaining: number;
  compOffEarned: number;
  compOffUsed: number;
}

/**
 * Computes Emergency Leave summary from attendance-confirmed leave allocations
 * (starts at 0 and increments by +1 per employee whenever monthly attendance confirmation completes).
 */
export function computeEmployeeLeaveSummary(
  employeeId: string,
  leaves: LeaveRequest[],
  joiningDate?: string,
  balances?: Record<string, number>,
  todayIsoParam?: string
): EmployeeLeaveSummary {
  let todayIso = todayIsoParam;
  if (!todayIso) {
    try {
      todayIso = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    } catch {
      todayIso = new Date().toISOString().slice(0, 10);
    }
  }

  const year = todayIso.slice(0, 4);
  const currentPeriod = todayIso.slice(0, 7);

  const myYearLeaves = leaves.filter(
    (l) =>
      l.employeeId === employeeId &&
      l.type !== "Comp-Off" &&
      l.type !== "Week Off" &&
      l.startDate.startsWith(year)
  );

  const approvedUsedInYear = myYearLeaves
    .filter((l) => l.status === "Approved")
    .reduce((sum, l) => sum + (Number(l.days) || 1), 0);

  const usedThisMonth = myYearLeaves
    .filter((l) => l.status !== "Rejected" && l.startDate.startsWith(currentPeriod))
    .reduce((sum, l) => sum + (Number(l.days) || 1), 0);

  // Strict confirmation-based allocation: starts at 0 until Attendance Confirmation grants +1 for the month
  const leavesEarned = Math.max(0, Number(balances?.["Emergency Leave Earned"] ?? 0));
  const leavesUsed =
    balances?.["Emergency Leave Used"] !== undefined
      ? Math.max(0, Number(balances["Emergency Leave Used"]))
      : approvedUsedInYear;
  const totalRemaining =
    balances?.["Emergency Leave"] !== undefined
      ? Math.max(0, Number(balances["Emergency Leave"]))
      : Math.max(0, leavesEarned - leavesUsed);
  const availableThisMonth = Math.min(Math.max(0, 1 - usedThisMonth), totalRemaining);

  const compOffRemaining = balances?.["Comp-Off"] ?? 0;
  const compOffUsed = balances?.["Comp-Off Used"] ?? 0;
  const compOffEarned = balances?.["Comp-Off Earned"] ?? compOffRemaining + compOffUsed;

  return {
    year,
    monthlyRate: 1,
    leavesEarned,
    leavesUsed,
    totalRemaining,
    usedThisMonth,
    availableThisMonth,
    compOffRemaining,
    compOffEarned,
    compOffUsed,
  };
}

/**
 * Parses "10:15", "10:15 AM", "02:30 pm", etc. into minutes since midnight.
 */
export function parseTimeToMinutes(str?: string): number | null {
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
}

/**
 * Returns current IST date string (YYYY-MM-DD) and minutes since IST midnight.
 */
export function getCurrentIstTime(now: Date = new Date()): { dateStr: string; minutes: number } {
  const ist = new Date(now.getTime() + 19_800_000);
  return {
    dateStr: ist.toISOString().slice(0, 10),
    minutes: ist.getUTCHours() * 60 + ist.getUTCMinutes(),
  };
}

/**
 * Generates sequential employee IDs in the format `GVKEMPYYYYDDMM0001`
 * (IST registration date + 4-digit incrementing registration counter).
 */
export function generateNextGvkEmployeeId(
  existingIds: Array<string | undefined | null>,
  now: Date = new Date()
): string {
  const { dateStr } = getCurrentIstTime(now); // YYYY-MM-DD in IST
  const [yyyy, mm, dd] = dateStr.split("-");
  const dateCode = `${yyyy}${dd}${mm}`; // YYYYDDMM
  let maxSeq = 0;
  for (const rawId of existingIds) {
    const match = /^GVKEMP\d{8}(\d+)$/i.exec(String(rawId || "").trim());
    if (match) {
      const seq = parseInt(match[1], 10);
      if (!Number.isNaN(seq) && seq > maxSeq) {
        maxSeq = seq;
      }
    }
  }
  return `GVKEMP${dateCode}${String(maxSeq + 1).padStart(4, "0")}`;
}

/**
 * Computes exact worked minutes between checkIn and checkOut labels.
 * When `includeLiveElapsed` is true for today's active check-in (no checkOut yet),
 * computes elapsed minutes from checkIn up to current IST time purely on client.
 */
export function computeWorkedMinutes(
  checkIn?: string | null,
  checkOut?: string | null,
  fallbackTotalHours?: number | null,
  options?: { date?: string; includeLiveElapsed?: boolean; nowDate?: Date }
): number {
  const inMins = parseTimeToMinutes(checkIn || undefined);
  const outMins = parseTimeToMinutes(checkOut || undefined);
  if (inMins !== null && outMins !== null && outMins > inMins) {
    return outMins - inMins;
  }
  if (options?.includeLiveElapsed && inMins !== null && !checkOut && options.date) {
    const istNow = getCurrentIstTime(options.nowDate);
    if (options.date === istNow.dateStr && istNow.minutes > inMins) {
      return istNow.minutes - inMins;
    }
  }
  return fallbackTotalHours ? Math.round(fallbackTotalHours * 60) : 0;
}

/**
 * Converts exact minutes into high-precision decimal hours (to avoid 0.1h = 6m rounding loss).
 */
export function minutesToExactHours(minutes: number): number {
  if (!minutes || minutes <= 0) return 0;
  return Math.round((minutes / 60) * 10000) / 10000;
}

export interface LoginClassification {
  tier: "on_time" | "grace" | "late" | "half_day" | "unknown";
  status: "Present" | "Late" | "Half Day";
  lateMinutes: number;
  label: string;
}

/**
 * Classifies a daily check-in time according to GVK Edutech Login Policy:
 * - Office timings: 10:00 AM – 6:30 PM
 * - Grace time up to 10 mins (10:10 AM) accepted for up to 3 logins/month
 * - Up to 12:00 noon: Considered a late login
 * - After 12:00 noon: Half-day salary cut
 */
export function classifyLoginTime(
  checkIn?: string,
  priorGraceCountInMonth = 0
): LoginClassification {
  const mins = parseTimeToMinutes(checkIn);
  if (mins === null) {
    return { tier: "unknown", status: "Present", lateMinutes: 0, label: "No check-in" };
  }

  const shiftStart = 10 * 60; // 10:00 AM (600)
  const graceEnd = shiftStart + GVK_POLICY.graceMinutes; // 10:10 AM (610)
  const noonCutoff = GVK_POLICY.lateNoonCutoffMinutes; // 12:00 PM (720)

  // Every employee is NOT late up to 10:10 AM; late minutes start counting from 10:11 AM
  if (mins <= graceEnd) {
    return { tier: "on_time", status: "Present", lateMinutes: 0, label: "On time" };
  }

  if (mins <= noonCutoff) {
    return {
      tier: "late",
      status: "Late",
      lateMinutes: mins - graceEnd,
      label: "Late login (from 10:11 AM)",
    };
  }

  return {
    tier: "half_day",
    status: "Half Day",
    lateMinutes: mins - graceEnd,
    label: "After 12:00 noon (Half-day salary cut)",
  };
}

export interface MonthlyAttendanceSummary {
  period: string;
  graceUsed: number;
  lateLogins: number;
  halfDayAfterNoonCount: number;
  absentDays: number;
  lateLopDays: number;
  halfDayLopDays: number;
  absentLopDays: number;
  excessLeaveLopDays: number;
  rawLopDays: number;
  cappedLopDays: number;
  isLopCapped: boolean;
  consecutiveAbsentMax: number;
  abandonmentRisk: boolean; // >= 5 consecutive calendar days absent
  holidayWorkDays: number;
  paidLeavesTakenInMonth: number;
  breakdownText: string;
}

/**
 * Evaluates a single employee's monthly attendance + leave records under GVK Edutech policies.
 */
export function evaluateMonthlyAttendancePolicy(
  employeeId: string,
  period: string,
  attendanceRecords: AttendanceRecord[],
  leaveRequests: LeaveRequest[] = [],
  employee?: Employee,
  holidays: Holiday[] = []
): MonthlyAttendanceSummary {
  const empMonthAtt = attendanceRecords
    .filter((r) => r.employeeId === employeeId && r.date.startsWith(period))
    .sort((a, b) => a.date.localeCompare(b.date));

  const holidayDates = new Set(
    holidays.filter((h) => h.date.startsWith(period)).map((h) => h.date)
  );

  // Approved leaves covering dates in this month
  const approvedLeavesInMonth = leaveRequests.filter(
    (l) =>
      l.employeeId === employeeId &&
      l.status === "Approved" &&
      (l.startDate.startsWith(period) || l.endDate.startsWith(period))
  );

  let graceUsed = 0;
  let lateLogins = 0;
  let halfDayAfterNoonCount = 0;
  let absentDays = 0;
  let holidayWorkDays = 0;

  let consecutiveAbsent = 0;
  let consecutiveAbsentMax = 0;
  let prevAbsentDate: string | null = null;

  const weekOffPolicy = getEmployeeWeekOffPolicy(employee);
  const approvedWeekOffDates = new Set<string>();
  for (const lv of approvedLeavesInMonth) {
    if (lv.type === "Week Off" && lv.startDate) {
      const endStr = lv.endDate || lv.startDate;
      let cur = new Date(lv.startDate + "T00:00:00Z");
      const end = new Date(endStr + "T00:00:00Z");
      while (!isNaN(cur.getTime()) && !isNaN(end.getTime()) && cur <= end) {
        approvedWeekOffDates.add(cur.toISOString().slice(0, 10));
        cur.setUTCDate(cur.getUTCDate() + 1);
      }
    }
  }

  const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

  for (const rec of empMonthAtt) {
    // Check if employee worked on their scheduled weekly off or official holiday -> Comp-Off / Encashment eligible
    const dayOfWeek = new Date(rec.date + "T00:00:00Z").getUTCDay();
    const isFixedOffDay =
      weekOffPolicy.mode === "fixed" && dayNames[dayOfWeek] === (weekOffPolicy.defaultDay || "Sunday");
    const isOffDay = isFixedOffDay || approvedWeekOffDates.has(rec.date) || holidayDates.has(rec.date);
    if (isOffDay && rec.checkIn && !["Week Off", "Holiday", "Absent", "Leave"].includes(rec.status)) {
      holidayWorkDays += 1;
    }

    if (rec.status === "Absent") {
      absentDays += 1;
      if (prevAbsentDate) {
        const diffDays = Math.round(
          (new Date(rec.date + "T00:00:00Z").getTime() -
            new Date(prevAbsentDate + "T00:00:00Z").getTime()) /
            86400000
        );
        consecutiveAbsent = diffDays === 1 ? consecutiveAbsent + 1 : 1;
      } else {
        consecutiveAbsent = 1;
      }
      prevAbsentDate = rec.date;
      if (consecutiveAbsent > consecutiveAbsentMax) {
        consecutiveAbsentMax = consecutiveAbsent;
      }
      continue;
    } else {
      prevAbsentDate = null;
      consecutiveAbsent = 0;
    }

    if (["Week Off", "Holiday", "Leave"].includes(rec.status)) {
      continue;
    }

    if (rec.checkIn) {
      const cls = classifyLoginTime(rec.checkIn, graceUsed);
      if (cls.tier === "grace") {
        graceUsed += 1;
      } else if (cls.tier === "late") {
        lateLogins += 1;
      } else if (cls.tier === "half_day") {
        halfDayAfterNoonCount += 1;
      } else if (cls.tier === "unknown") {
        if (rec.status === "Half Day") halfDayAfterNoonCount += 1;
        else if (rec.status === "Late") lateLogins += 1;
      }
    } else if (rec.status === "Late") {
      lateLogins += 1;
    } else if (rec.status === "Half Day") {
      halfDayAfterNoonCount += 1;
    }
  }

  // Automatic 3-lates LOP deduction removed from payroll (HR can still adjust LOP manually if needed)
  const lateLopDays = 0;
  const halfDayLopDays = halfDayAfterNoonCount * 0.5;
  const absentLopDays = absentDays;

  // Monthly paid leave cap check (1 leave/month in 1st year or months 1-11 post confirmation; Comp-Off & Week Off excluded)
  const paidLeavesTakenInMonth = approvedLeavesInMonth
    .filter((l) => l.type !== "Comp-Off" && l.type !== "Week Off")
    .reduce((sum, l) => sum + (l.days || 1), 0);

  const isTwelfthMonthAfterConfirmation = checkIsTwelfthMonth(employee?.joiningDate, period);
  const monthlyPaidAllowance = isTwelfthMonthAfterConfirmation ? 10 : 1;
  const excessLeaveLopDays = Math.max(0, paidLeavesTakenInMonth - monthlyPaidAllowance);

  const rawLopDays = Number(
    (halfDayLopDays + absentLopDays + excessLeaveLopDays).toFixed(1)
  );
  const cappedLopDays = Math.min(GVK_POLICY.maxMonthlyLopDays, rawLopDays);
  const isLopCapped = rawLopDays > GVK_POLICY.maxMonthlyLopDays;

  const parts: string[] = [];
  if (absentLopDays > 0) parts.push(`${absentLopDays} Absent`);
  if (halfDayAfterNoonCount > 0) parts.push(`${halfDayAfterNoonCount} Half-day (>12 PM)`);
  if (excessLeaveLopDays > 0) parts.push(`${excessLeaveLopDays}d excess leave (>1/mo)`);

  return {
    period,
    graceUsed,
    lateLogins,
    halfDayAfterNoonCount,
    absentDays,
    lateLopDays,
    halfDayLopDays,
    absentLopDays,
    excessLeaveLopDays,
    rawLopDays,
    cappedLopDays,
    isLopCapped,
    consecutiveAbsentMax,
    abandonmentRisk: consecutiveAbsentMax >= GVK_POLICY.abandonmentConsecutiveDays,
    holidayWorkDays,
    paidLeavesTakenInMonth,
    breakdownText: parts.length > 0 ? parts.join(" · ") : "No LOP deductions",
  };
}

export function getMonthsSinceJoining(joiningDate?: string, referenceDate?: string): number {
  if (!joiningDate) return 12;
  const start = new Date(joiningDate + "T00:00:00Z");
  const ref = referenceDate ? new Date(referenceDate + "T00:00:00Z") : new Date();
  if (isNaN(start.getTime()) || isNaN(ref.getTime())) return 12;
  return Math.max(
    0,
    (ref.getUTCFullYear() - start.getUTCFullYear()) * 12 +
      (ref.getUTCMonth() - start.getUTCMonth())
  );
}

export function checkIsTwelfthMonth(joiningDate?: string, period?: string): boolean {
  if (!joiningDate || !period) return false;
  const months = getMonthsSinceJoining(joiningDate, `${period}-01`);
  // After 1 year (confirmation at month 12), the 12th month post-confirmation is month 23 or 11 modulo 12
  return months >= 23 && (months - 12) % 12 === 11;
}

export interface LeavePolicyValidation {
  todayIso: string;
  isFirstYear: boolean;
  isAdvanceNoticeMet: boolean;
  isExtenuating: boolean;
  usedInTargetMonth: number;
  excessDaysAsLop: number;
  warnings: string[];
  blockingError?: string;
}

/**
 * Validates a leave request against GVK Edutech Leave Policy & Leave Procedure:
 * 1. Must be applied/approved at least 1 day in advance unless extenuating circumstance (accident, demise)
 * 2. Max 1 leave/month in Year 1 (extra = LOP) or 10/year post-confirmation (max 1/mo for first 11 mos)
 * 3. Carry forward is not permitted
 */
export function validateLeavePolicyRequest(params: {
  startDate: string;
  days: number;
  type: string;
  reasonCategory?: string;
  joiningDate?: string;
  existingLeaves: LeaveRequest[];
  employeeId: string;
  todayIso?: string;
  weekOffMode?: "fixed" | "flexible";
}): LeavePolicyValidation {
  let todayIso = params.todayIso;
  if (!todayIso) {
    try {
      todayIso = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    } catch {
      todayIso = new Date().toISOString().slice(0, 10);
    }
  }

  const isWeekOff = params.type === "Week Off";
  const targetMonth = params.startDate.slice(0, 7);
  const monthsWorked = getMonthsSinceJoining(params.joiningDate, params.startDate);
  const isFirstYear = monthsWorked < 12;

  const isExtenuating = EXTENUATING_CATEGORIES.some(
    (c) =>
      (params.reasonCategory || "").toLowerCase().includes(c.toLowerCase()) ||
      (params.reasonCategory || "").toLowerCase().includes("accident") ||
      (params.reasonCategory || "").toLowerCase().includes("demise") ||
      (params.reasonCategory || "").toLowerCase().includes("bereavement") ||
      (params.reasonCategory || "").toLowerCase().includes("emergency")
  );

  // At least 1 day in advance means startDate > todayIso (Week Off employee choice does not require advance block)
  const isAdvanceNoticeMet = isWeekOff ? true : params.startDate > todayIso;

  const usedInTargetMonth = params.existingLeaves
    .filter(
      (l) =>
        l.employeeId === params.employeeId &&
        l.status !== "Rejected" &&
        l.type !== "Comp-Off" &&
        l.type !== "Week Off" &&
        l.startDate.startsWith(targetMonth)
    )
    .reduce((sum, l) => sum + (l.days || 1), 0);

  const isTwelfthPostConfirm = checkIsTwelfthMonth(params.joiningDate, targetMonth);
  const monthlyAllowance =
    params.type === "Comp-Off" || isWeekOff || isTwelfthPostConfirm ? 99 : 1;
  const totalWithRequest =
    params.type === "Comp-Off" || isWeekOff ? 0 : usedInTargetMonth + params.days;
  const excessDaysAsLop = Math.max(0, totalWithRequest - monthlyAllowance);

  const warnings: string[] = [];
  let blockingError: string | undefined;

  if (isWeekOff && params.weekOffMode === "flexible") {
    warnings.push("Telecaller / Flexible Week Off: automatically approved on submission without deducting leave quota.");
  } else if (!isAdvanceNoticeMet && !isExtenuating) {
    blockingError =
      "Policy requires leave approval at least 1 day in advance. For same-day/past dates, select an extenuating category (Accident / Medical Emergency or Bereavement / Demise).";
    warnings.push(
      "Requires at least 1 day advance notice unless extenuating circumstance (accident, demise)."
    );
  } else if (!isAdvanceNoticeMet && isExtenuating) {
    warnings.push(
      "Extenuating circumstance exception applied (subject to Regional Director / Operations Head approval)."
    );
  }

  if (excessDaysAsLop > 0) {
    warnings.push(
      isFirstYear
        ? `First-year policy allows max 1 leave/month (${usedInTargetMonth} already used in ${targetMonth}). ${excessDaysAsLop} day(s) will result in Loss of Pay (LOP).`
        : `Monthly cap is 1 leave/month for months 1–11 (${usedInTargetMonth} already used in ${targetMonth}). ${excessDaysAsLop} day(s) will be Loss of Pay (LOP) unless in 12th confirmation month.`
    );
  }

  return {
    todayIso,
    isFirstYear,
    isAdvanceNoticeMet,
    isExtenuating,
    usedInTargetMonth,
    excessDaysAsLop,
    warnings,
    blockingError,
  };
}
