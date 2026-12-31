import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/db";
import { Attendance, MonthlyAttendanceConfirmation } from "@/models/Attendance";
import { Employee } from "@/models/Employee";
import { Holiday } from "@/models/Holiday";
import { LeaveRequest, LeaveBalance } from "@/models/Leave";
import { AuditLog } from "@/models/AuditLog";
import { resolveRequestActor } from "@/lib/auth";
import { evaluateMonthlyAttendancePolicy, classifyLoginTime, computeWorkedMinutes } from "@/lib/policies";

export const dynamic = "force-dynamic";

function getCurrentIstPeriod(): string {
  try {
    return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(0, 7);
  } catch {
    return new Date().toISOString().slice(0, 7);
  }
}

function nextYearMonth(ym: string): string {
  const [yStr, mStr] = ym.split("-");
  const d = new Date(Date.UTC(Number(yStr) || 2026, (Number(mStr) || 1) - 1 + 1, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

function formatMonthLabel(ym: string): string {
  try {
    return new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("en-IN", {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    });
  } catch {
    return ym;
  }
}

function formatConfirmationDoc(doc: any) {
  return {
    id: doc._id ? doc._id.toString() : `${doc.employeeId}_${doc.period}`,
    employeeId: doc.employeeId,
    employeeName: doc.employeeName,
    department: doc.department,
    branch: doc.branch,
    period: doc.period,
    status: doc.status || "Confirmed",
    confirmedBy: doc.confirmedBy,
    confirmedById: doc.confirmedById,
    confirmedByRole: doc.confirmedByRole,
    confirmedAt: doc.confirmedAt ? new Date(doc.confirmedAt).toISOString() : new Date().toISOString(),
    remarks: doc.remarks,
    snapshot: doc.snapshot,
  };
}

export async function GET(req: NextRequest) {
  try {
    const actor = await resolveRequestActor(req);
    const { searchParams } = new URL(req.url);
    const periodParam = searchParams.get("period");
    const period =
      periodParam && /^\d{4}-\d{2}$/.test(periodParam) ? periodParam : getCurrentIstPeriod();

    const conn = await connectToDatabase();
    if (!conn) {
      return NextResponse.json({ success: true, period, confirmations: [] });
    }

    const query: any = { period };
    if (actor?.role === "employee" && (actor.employeeId || actor.userId)) {
      query.employeeId = actor.employeeId || actor.userId;
    }

    const docs = await MonthlyAttendanceConfirmation.find(query).sort({ confirmedAt: -1 }).lean();
    return NextResponse.json(
      {
        success: true,
        period,
        confirmations: docs.map(formatConfirmationDoc),
      },
      { headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } }
    );
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const actor = await resolveRequestActor(req);
    if (!actor) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json();
    const actorEmpId = actor.employeeId || actor.userId;
    const targetEmployeeId = String(body.employeeId || actorEmpId || "").trim();
    const period = String(body.period || getCurrentIstPeriod()).trim();
    const remarks = typeof body.remarks === "string" ? body.remarks.trim() : undefined;

    if (!targetEmployeeId) {
      return NextResponse.json({ error: "employeeId is required." }, { status: 400 });
    }
    if (!/^\d{4}-\d{2}$/.test(period)) {
      return NextResponse.json({ error: "period must be YYYY-MM." }, { status: 400 });
    }

    const conn = await connectToDatabase();
    if (!conn) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }

    const emp = await Employee.findOne({ employeeId: targetEmployeeId }).lean();
    if (!emp) {
      return NextResponse.json({ error: `Employee ${targetEmployeeId} not found.` }, { status: 404 });
    }

    if (actor.role === "employee" && targetEmployeeId !== actorEmpId) {
      return NextResponse.json(
        { error: "Forbidden. Employees can only confirm their own monthly attendance." },
        { status: 403 }
      );
    }

    if (
      actor.role === "manager" &&
      targetEmployeeId !== actorEmpId &&
      emp.reportingManagerId !== actorEmpId
    ) {
      return NextResponse.json(
        { error: "Forbidden. Managers can only confirm their own or direct team members' attendance." },
        { status: 403 }
      );
    }

    const [rawAtt, rawLeaves, rawHolidays] = await Promise.all([
      Attendance.find({ employeeId: targetEmployeeId, date: { $regex: `^${period}` } }).lean(),
      LeaveRequest.find({ employeeId: targetEmployeeId, startDate: { $regex: `^${period}` } }).lean(),
      Holiday.find({ date: { $regex: `^${period}` } }).lean(),
    ]);

    const formattedAtt: any[] = rawAtt.map((r: any) => {
      const loginClass = r.checkIn ? classifyLoginTime(r.checkIn) : null;
      const mappedStatus =
        r.status === "On Leave" ? "Leave" : r.status === "Half-day" ? "Half Day" : r.status || "Present";
      return {
        id: r._id.toString(),
        employeeId: r.employeeId,
        date: r.date,
        shiftId: "SH-GEN",
        checkIn: r.checkIn || undefined,
        checkOut: r.checkOut || undefined,
        workedMinutes: computeWorkedMinutes(r.checkIn, r.checkOut, r.totalHours),
        lateMinutes: loginClass ? loginClass.lateMinutes : r.status === "Late" ? 15 : 0,
        status: mappedStatus,
        source: r.source || "Biometric",
        confirmation: r.confirmation || "Confirmed",
      };
    });

    const formattedLeaves: any[] = rawLeaves.map((l: any) => ({
      id: l._id.toString(),
      employeeId: l.employeeId,
      type: l.leaveType || l.type || "Emergency Leave",
      startDate: l.startDate,
      endDate: l.endDate,
      days: l.daysCount || l.days || 1,
      reason: l.reason || "",
      status: l.status === "HR Approved" || l.status === "Manager Approved" ? "Approved" : l.status,
      timeline: [],
    }));

    const formattedHolidays: any[] = rawHolidays.map((h: any) => ({
      id: h.holidayId || h._id?.toString() || "",
      name: h.name,
      date: h.date,
      branches: h.branches || "All",
    }));

    const policyEval = evaluateMonthlyAttendancePolicy(
      targetEmployeeId,
      period,
      formattedAtt,
      formattedLeaves,
      emp as any,
      formattedHolidays
    );

    const snapshot = {
      presentDays: formattedAtt.filter((a) => a.status === "Present").length,
      lateDays: formattedAtt.filter((a) => a.status === "Late").length,
      halfDays: formattedAtt.filter((a) => a.status === "Half Day").length,
      leaveDays: formattedAtt.filter((a) => a.status === "Leave").length,
      absentDays: formattedAtt.filter((a) => a.status === "Absent").length,
      weekOffDays: formattedAtt.filter((a) => a.status === "Week Off").length,
      holidayDays: formattedAtt.filter((a) => a.status === "Holiday").length,
      lopDays: policyEval.cappedLopDays,
    };

    const now = new Date();
    const saved = await MonthlyAttendanceConfirmation.findOneAndUpdate(
      { employeeId: targetEmployeeId, period },
      {
        $set: {
          employeeId: targetEmployeeId,
          employeeName: emp.name || targetEmployeeId,
          department: emp.department,
          branch: emp.branch,
          period,
          status: "Confirmed",
          confirmedBy: actor.name || targetEmployeeId,
          confirmedById: actorEmpId || actor.userId,
          confirmedByRole: actor.role,
          confirmedAt: now,
          ...(remarks ? { remarks } : {}),
          snapshot,
        },
      },
      { upsert: true, new: true }
    ).lean();

    // Mark daily attendance records for this month as Confirmed (unless already Locked)
    await Attendance.updateMany(
      {
        employeeId: targetEmployeeId,
        date: { $regex: `^${period}` },
        confirmation: { $ne: "Locked" },
      },
      { $set: { confirmation: "Confirmed" } }
    );

    // Allocate +1 Emergency Leave credit once per confirmed month (for the upcoming month, e.g. Dec 2026 -> Jan 2027)
    const benefitPeriod = nextYearMonth(period);
    const benefitYear = Number(benefitPeriod.slice(0, 4)) || new Date().getFullYear();
    const benefitMonthLabel = formatMonthLabel(benefitPeriod);

    let existingBal = await LeaveBalance.findOne({ employeeId: targetEmployeeId });
    if (!existingBal) {
      existingBal = await LeaveBalance.create({
        employeeId: targetEmployeeId,
        year: benefitYear,
        casualLeave: { total: 0, used: 0, remaining: 0 },
        sickLeave: { total: 0, used: 0, remaining: 0 },
        compOff: { total: 0, used: 0, remaining: 0 },
        allocatedConfirmationPeriods: [],
        allocatedForPeriods: [],
      });
    }

    const prevYear = Number(existingBal.year || 0);
    const prevTotal = prevYear === benefitYear ? Number(existingBal.casualLeave?.total || 0) : 0;
    const prevUsed = prevYear === benefitYear ? Number(existingBal.casualLeave?.used || 0) : 0;
    const nextTotal = prevTotal + 1;
    const nextRemaining = Math.max(0, nextTotal - prevUsed);

    const updatedBal = await LeaveBalance.findOneAndUpdate(
      {
        employeeId: targetEmployeeId,
        allocatedConfirmationPeriods: { $ne: period },
      },
      {
        $set: {
          year: benefitYear,
          "casualLeave.total": nextTotal,
          "casualLeave.used": prevUsed,
          "casualLeave.remaining": nextRemaining,
        },
        $addToSet: {
          allocatedConfirmationPeriods: period,
          allocatedForPeriods: benefitPeriod,
        },
      },
      { new: true }
    ).lean();

    const leaveAllocatedNow = Boolean(updatedBal);
    const finalBal = updatedBal || existingBal.toObject();

    await AuditLog.create({
      auditId: `AU-${Date.now()}`,
      user: actor.name || actor.role,
      userId: actor.userId || actorEmpId,
      role: actor.role,
      action: "Confirmed Monthly Attendance for Payroll",
      module: "Attendance",
      record: `${emp.name} (${targetEmployeeId}) · ${period}`,
      outcome: "Success",
      details: `Present: ${snapshot.presentDays}, Late: ${snapshot.lateDays}, Leave: ${snapshot.leaveDays}, Week Off: ${snapshot.weekOffDays}, LOP: ${snapshot.lopDays}${leaveAllocatedNow ? ` | +1 Leave Allocated for ${benefitMonthLabel}` : ""}${remarks ? ` | ${remarks}` : ""}`,
    }).catch(() => {});

    return NextResponse.json({
      success: true,
      confirmation: formatConfirmationDoc(saved),
      leaveAllocated: {
        allocated: leaveAllocatedNow,
        period,
        benefitPeriod,
        benefitMonthLabel,
        balance: {
          total: Number(finalBal.casualLeave?.total ?? 0),
          used: Number(finalBal.casualLeave?.used ?? 0),
          remaining: Number(finalBal.casualLeave?.remaining ?? 0),
        },
      },
    });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
