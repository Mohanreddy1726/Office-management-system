import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/db";
import { LeaveRequest, LeaveBalance } from "@/models/Leave";
import { Employee } from "@/models/Employee";
import { Attendance } from "@/models/Attendance";
import { Notification } from "@/models/Notification";
import { AuditLog } from "@/models/AuditLog";
import { resolveRequestActor } from "@/lib/auth";
import { getMockStore } from "@/lib/mock-db";
import { getEmployeeWeekOffPolicy, validateLeavePolicyRequest } from "@/lib/policies";

export const dynamic = "force-dynamic";

async function syncWeekOffAttendanceDays(
  emp: { employeeId: string; name?: string; department?: string; branch?: string },
  startDate: string,
  endDate: string
) {
  try {
    const start = new Date(startDate + "T00:00:00Z");
    const end = new Date((endDate || startDate) + "T00:00:00Z");
    if (isNaN(start.getTime()) || isNaN(end.getTime())) return;

    for (let i = 0; i < 31 && start <= end; i++) {
      const dStr = start.toISOString().slice(0, 10);
      const existing = await Attendance.findOne({ employeeId: emp.employeeId, date: dStr });
      if (!existing || !existing.checkIn) {
        await Attendance.findOneAndUpdate(
          { employeeId: emp.employeeId, date: dStr },
          {
            $set: {
              employeeId: emp.employeeId,
              employeeName: emp.name || "Employee",
              department: emp.department || "Operations",
              branch: emp.branch || "Headquarters",
              date: dStr,
              status: "Week Off",
              totalHours: 0,
              source: "Manual",
              confirmation: "Confirmed",
              deviceUsed: "Employee Week Off Choice",
            },
          },
          { upsert: true }
        );
      }
      start.setUTCDate(start.getUTCDate() + 1);
    }
  } catch (err) {
    console.warn("[WeekOff Attendance Sync Warning]", err);
  }
}

export async function GET(req: NextRequest) {
  try {
    const actor = await resolveRequestActor(req);
    const isEmployee = actor?.role === "employee" && Boolean(actor?.employeeId);
    const currentEmpId = actor?.employeeId || actor?.userId;

    const conn = await connectToDatabase();
    if (conn) {
      const query: any = {};
      // Regular employees only see their own requests if explicitly authenticated as employee
      if (isEmployee && currentEmpId) {
        query.employeeId = currentEmpId;
      }
      // Super Admin, HR Admin, Managers, and general reads see all requests
      const rawRequests = await LeaveRequest.find(query).sort({ createdAt: -1 }).lean();

      const requests = rawRequests.map((r: any) => {
        const id = r._id.toString();
        const rawStatus = r.status || "Submitted";
        const normalizedStatus =
          rawStatus === "HR Approved" || rawStatus === "Manager Approved" ? "Approved" : rawStatus;

        return {
          id,
          _id: id,
          employeeId: r.employeeId,
          employeeName: r.employeeName || "Employee",
          department: r.department || "Operations",
          branch: r.branch || "Headquarters",
          type: r.leaveType || r.type || "Emergency Leave",
          leaveType: r.leaveType || r.type || "Emergency Leave",
          startDate: r.startDate,
          endDate: r.endDate,
          days: r.days || r.daysCount || 1,
          daysCount: r.daysCount || r.days || 1,
          isHalfDay: !!r.isHalfDay,
          halfDay: r.halfDay,
          reason: r.reason || "Personal Leave",
          reasonCategory: r.reasonCategory || "Personal / Family",
          handoverEmployeeId: r.handoverEmployeeId,
          emergencyContact: r.emergencyContact,
          documentNote: r.documentNote,
          status: normalizedStatus,
          managerDecision: r.managerDecision,
          managerNote: r.managerNote,
          decisionNote: r.decisionNote,
          reviewedBy: r.reviewedBy,
          reviewedAt: r.reviewedAt,
          timeline:
            Array.isArray(r.timeline) && r.timeline.length > 0
              ? r.timeline.map((t: any) => ({
                  stage: t.stage,
                  actor: t.actor,
                  at:
                    typeof t.at === "string"
                      ? t.at
                      : t.at
                      ? new Date(t.at).toISOString().slice(0, 16).replace("T", " ")
                      : new Date().toISOString().slice(0, 16).replace("T", " "),
                  note: t.note,
                }))
              : [
                  {
                    stage: "Submitted",
                    actor: r.employeeName || r.employeeId,
                    at: r.startDate || new Date().toISOString().slice(0, 10),
                    note: "Application submitted",
                  },
                ],
          createdAt: r.createdAt,
        };
      });

      let balance = null;
      if (currentEmpId) {
        balance = await LeaveBalance.findOne({ employeeId: currentEmpId });
        if (!balance) {
          balance = await LeaveBalance.create({ employeeId: currentEmpId });
        }
      }

      const balQuery = isEmployee && currentEmpId ? { employeeId: currentEmpId } : {};
      const allBalances = await LeaveBalance.find(balQuery).lean();
      const compOffBalances: Record<string, { total: number; used: number; remaining: number }> = {};
      const leaveBalances: Record<
        string,
        {
          emergencyTotal: number;
          emergencyUsed: number;
          emergencyRemaining: number;
          allocatedConfirmationPeriods: string[];
          allocatedForPeriods: string[];
        }
      > = {};
      for (const b of allBalances as any[]) {
        compOffBalances[b.employeeId] = {
          total: b.compOff?.total ?? 0,
          used: b.compOff?.used ?? 0,
          remaining: b.compOff?.remaining ?? 0,
        };
        leaveBalances[b.employeeId] = {
          emergencyTotal: b.casualLeave?.total ?? 0,
          emergencyUsed: b.casualLeave?.used ?? 0,
          emergencyRemaining: b.casualLeave?.remaining ?? 0,
          allocatedConfirmationPeriods: Array.isArray(b.allocatedConfirmationPeriods)
            ? b.allocatedConfirmationPeriods
            : [],
          allocatedForPeriods: Array.isArray(b.allocatedForPeriods)
            ? b.allocatedForPeriods
            : [],
        };
      }

      return NextResponse.json({ success: true, requests, balance, compOffBalances, leaveBalances });
    } else {
      const store = getMockStore();
      let reqs = store.leaves;
      if (isEmployee && currentEmpId) {
        reqs = reqs.filter((r) => r.employeeId === currentEmpId);
      }
      const bal = store.leaveBalances[currentEmpId || "OF-1001"] || store.leaveBalances["OF-1001"];
      return NextResponse.json({ success: true, requests: reqs, balance: bal, compOffBalances: {} });
    }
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
    const role = actor.role;

    const body = await req.json();

    // Ignore legacy batch leaves so stale localStorage cannot resurrect deleted records
    if (body.leaves) {
      return NextResponse.json({ success: true, message: "Batch recreation ignored" });
    }

    if (!body.startDate) {
      return NextResponse.json({ error: "startDate is required" }, { status: 400 });
    }
    const applicantId = body.employeeId || actor.employeeId || actor.userId || "OF-1001";
    const leaveType = body.type || body.leaveType || "Emergency Leave";
    const startDate = body.startDate;
    const endDate = body.endDate || startDate;
    const days = body.days !== undefined ? Number(body.days) : body.isHalfDay ? 0.5 : 1;
    const isHalfDay = !!body.isHalfDay || !!body.halfDay;
    const reason = body.reason || (leaveType === "Week Off" ? "Preferred employee weekly off" : "Personal Leave");

    const conn = await connectToDatabase();
    if (conn) {
      const emp = await Employee.findOne({ employeeId: applicantId });
      const empName = emp?.name || actor.name || "Employee";
      const empDept = emp?.department || "Operations";
      const empBranch = emp?.branch || "Headquarters";
      const weekOffPolicy = getEmployeeWeekOffPolicy(emp || undefined);

      const targetMonth = startDate.slice(0, 7);
      const existingMonthLeaves = await LeaveRequest.find({
        employeeId: applicantId,
        startDate: { $regex: `^${targetMonth}` },
      });

      const policyCheck = validateLeavePolicyRequest({
        startDate,
        days,
        type: leaveType,
        reasonCategory: body.reasonCategory || reason,
        joiningDate: emp?.joiningDate,
        existingLeaves: existingMonthLeaves.map((l: any) => ({
          id: l._id.toString(),
          employeeId: l.employeeId,
          type: (l.leaveType || l.type || "Emergency Leave") as any,
          startDate: l.startDate,
          endDate: l.endDate,
          days: l.daysCount || l.days || 1,
          reason: l.reason || "",
          status: l.status,
          timeline: [],
        })),
        employeeId: applicantId,
        weekOffMode: weekOffPolicy.mode,
      });

      const isAdminOverride = role === "super_admin" || role === "hr_admin";
      if (policyCheck.blockingError && !isAdminOverride) {
        return NextResponse.json({ error: policyCheck.blockingError }, { status: 400 });
      }

      const isAutoApprovedWeekOff = leaveType === "Week Off" && weekOffPolicy.mode === "flexible";
      const policyNote = isAutoApprovedWeekOff
        ? "Auto-approved per Telecaller employee-choice Week Off policy"
        : policyCheck.warnings.length > 0
        ? `Policy note: ${policyCheck.warnings.join(" ")}`
        : "Application submitted for review";

      const now = new Date();
      const timelineEntries: any[] = [
        {
          stage: "Submitted",
          actor: empName,
          at: now,
          note: isAutoApprovedWeekOff ? "Requested preferred Week Off day" : policyNote,
        },
      ];
      if (isAutoApprovedWeekOff) {
        timelineEntries.push({
          stage: "Approved",
          actor: "Auto-Approved (System Policy)",
          at: now,
          note: "Auto-approved — Telecaller employee-choice Week Off",
        });
      }

      const leave = await LeaveRequest.create({
        employeeId: applicantId,
        employeeName: empName,
        department: empDept,
        branch: empBranch,
        leaveType,
        type: leaveType,
        startDate,
        endDate,
        daysCount: days,
        days,
        isHalfDay,
        halfDay: body.halfDay,
        reason,
        reasonCategory: body.reasonCategory,
        handoverEmployeeId: body.handoverEmployeeId,
        emergencyContact: body.emergencyContact,
        documentNote: body.documentNote,
        status: isAutoApprovedWeekOff ? "Approved" : "Submitted",
        decisionNote: isAutoApprovedWeekOff ? "Auto-approved (Employee Week Off Choice)" : undefined,
        reviewedBy: isAutoApprovedWeekOff ? "Auto-Approved (Week Off Choice)" : undefined,
        reviewedAt: isAutoApprovedWeekOff ? now : undefined,
        timeline: timelineEntries,
      });

      if (isAutoApprovedWeekOff) {
        await syncWeekOffAttendanceDays(
          { employeeId: applicantId, name: empName, department: empDept, branch: empBranch },
          startDate,
          endDate
        );
        await Notification.create({
          id: `NT-WO-${Date.now()}`,
          title: `Week Off Auto-Approved: ${empName}`,
          message: `${empName} (${empDept}) opted for Week Off on ${startDate}${endDate !== startDate ? ` to ${endDate}` : ""}. Auto-approved per policy.`,
          description: `${empName} chose Week Off on ${startDate}`,
          category: "Approvals",
          type: "info",
          priority: "Normal",
          targetRole: "manager",
          targetEmployeeId: applicantId,
          link: "/leave",
          read: false,
          timestamp: now.toISOString().slice(0, 16).replace("T", " "),
        }).catch(() => {});
      }

      // Audit Log
      try {
        await AuditLog.create({
          auditId: `AU-${Date.now()}`,
          user: actor.name || empName,
          userId: actor.userId || applicantId,
          role: actor.role || "employee",
          action: isAutoApprovedWeekOff ? "Auto-Approved Telecaller Week Off" : "Submitted Leave Application",
          module: "Leave",
          record: `${empName} (${applicantId}) - ${leaveType} (${days}d)`,
          outcome: "Success",
          details: `${startDate} to ${endDate} | Reason: ${reason}`,
        });
      } catch (auditErr) {
        console.warn("[Leave Audit Log Warning]", auditErr);
      }

      return NextResponse.json({
        success: true,
        autoApproved: isAutoApprovedWeekOff,
        leave: {
          id: leave._id.toString(),
          _id: leave._id.toString(),
          employeeId: leave.employeeId,
          employeeName: leave.employeeName,
          department: leave.department,
          branch: leave.branch,
          type: leave.leaveType,
          startDate: leave.startDate,
          endDate: leave.endDate,
          days: leave.daysCount,
          halfDay: leave.halfDay,
          reason: leave.reason,
          reasonCategory: leave.reasonCategory,
          handoverEmployeeId: leave.handoverEmployeeId,
          emergencyContact: leave.emergencyContact,
          documentNote: leave.documentNote,
          status: leave.status,
          decisionNote: leave.decisionNote,
          reviewedBy: leave.reviewedBy,
          timeline: leave.timeline,
          createdAt: leave.createdAt,
        },
      });
    } else {
      const store = getMockStore();
      const newLeave = {
        _id: `LV-${Date.now()}`,
        id: `LV-${Date.now()}`,
        employeeId: applicantId,
        employeeName: actor.name || "Employee",
        department: "Operations",
        branch: "Headquarters",
        type: leaveType,
        leaveType,
        startDate,
        endDate,
        days,
        daysCount: days,
        isHalfDay,
        halfDay: body.halfDay,
        reason,
        status: leaveType === "Week Off" ? "Approved" : "Submitted",
        timeline: [{ stage: leaveType === "Week Off" ? "Approved" : "Submitted", actor: actor.name || applicantId, at: new Date() }],
      };
      store.leaves.unshift(newLeave);
      return NextResponse.json({ success: true, leave: newLeave });
    }
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const actor = await resolveRequestActor(req);
    if (!actor) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json();
    const { leaveId, id, action, decision, status, note, decisionNote } = body;
    const targetId = leaveId || id;

    if (!targetId) {
      return NextResponse.json({ error: "Leave ID is required" }, { status: 400 });
    }

    const finalDecision =
      decision || status || (action === "approve" ? "Approved" : action === "reject" ? "Rejected" : "Approved");
    const noteText =
      note ||
      decisionNote ||
      (finalDecision === "Approved"
        ? actor.role === "manager"
          ? "Approved by Manager"
          : "Approved by HR Admin"
        : "");

    if (finalDecision === "Rejected" && (!noteText || noteText.trim().length < 3)) {
      return NextResponse.json(
        { error: "An explanation / reason is required to reject a leave application." },
        { status: 400 }
      );
    }

    const conn = await connectToDatabase();
    if (conn) {
      let leave: any = null;
      if (mongoose.Types.ObjectId.isValid(targetId)) {
        leave = await LeaveRequest.findById(targetId);
      }
      if (!leave) {
        leave = await LeaveRequest.findOne({
          $or: [{ _id: targetId }, { employeeId: targetId }],
        }).sort({ createdAt: -1 });
      }

      if (!leave) {
        return NextResponse.json({ error: "Leave request not found" }, { status: 404 });
      }

      const prevStatus = leave.status;
      leave.status = finalDecision;
      leave.decisionNote = noteText;
      leave.reviewedBy = actor.name || "Admin";
      leave.reviewedAt = new Date();
      leave.timeline.push({
        stage: finalDecision,
        actor: actor.name || "Admin",
        at: new Date(),
        note: noteText,
      });
      await leave.save();

      // If approved (transitioning from non-approved), update LeaveBalance & sync Week Off attendance
      if (finalDecision === "Approved" && prevStatus !== "Approved") {
        if (leave.leaveType === "Week Off") {
          await syncWeekOffAttendanceDays(
            {
              employeeId: leave.employeeId,
              name: leave.employeeName,
              department: leave.department,
              branch: leave.branch,
            },
            leave.startDate,
            leave.endDate
          );
        } else {
          try {
            let bal = await LeaveBalance.findOne({ employeeId: leave.employeeId });
            if (!bal) {
              bal = await LeaveBalance.create({ employeeId: leave.employeeId });
            }
            const key = leave.leaveType === "Comp-Off" ? "compOff" : "casualLeave";
            if (bal[key]) {
              const defaultTotal = 0;
              bal[key].used = (bal[key].used || 0) + (leave.daysCount || leave.days || 1);
              bal[key].remaining = Math.max(0, (bal[key].total ?? defaultTotal) - bal[key].used);
              await bal.save();
            }
          } catch (balErr) {
            console.warn("[LeaveBalance Update Warning]", balErr);
          }
        }
      }

      // Audit Log
      try {
        await AuditLog.create({
          auditId: `AU-${Date.now()}`,
          user: actor.name || "Admin",
          userId: actor.userId || "ADM-001",
          role: actor.role || "super_admin",
          action: `Leave Application ${finalDecision}`,
          module: "Leave",
          record: `${leave.employeeName} (${leave.employeeId}) - ${leave.leaveType}`,
          outcome: "Success",
          details: `Decision: ${finalDecision} | Note: ${noteText}`,
        });
      } catch (auditErr) {
        console.warn("[Leave Audit Log Warning]", auditErr);
      }

      return NextResponse.json({ success: true, leave });
    } else {
      const store = getMockStore();
      const leave = store.leaves.find((l) => l._id === targetId || l.id === targetId);
      if (leave) {
        leave.status = finalDecision;
        leave.decisionNote = noteText;
      }
      return NextResponse.json({ success: true, leave });
    }
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const actor = await resolveRequestActor(req);
    if (!actor) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json({ error: "Leave ID is required" }, { status: 400 });
    }

    const conn = await connectToDatabase();
    if (conn) {
      let deletedDoc: any = null;
      if (mongoose.Types.ObjectId.isValid(id)) {
        deletedDoc = await LeaveRequest.findByIdAndDelete(id);
      }
      if (!deletedDoc) {
        deletedDoc = await LeaveRequest.findOneAndDelete({
          $or: [{ _id: id }, { employeeId: id }],
        });
      }

      if (deletedDoc) {
        try {
          await AuditLog.create({
            auditId: `AU-${Date.now()}`,
            user: actor.name || "Admin",
            userId: actor.userId || "ADM-001",
            role: actor.role || "super_admin",
            action: "Deleted Leave Application",
            module: "Leave",
            record: `${deletedDoc.employeeName} (${deletedDoc.employeeId}) - ${deletedDoc.leaveType}`,
            outcome: "Success",
          });
        } catch (auditErr) {
          console.warn("[Leave Delete Audit Warning]", auditErr);
        }
      }

      return NextResponse.json({ success: true, deleted: true, id });
    } else {
      const store = getMockStore();
      store.leaves = store.leaves.filter((l) => l._id !== id && l.id !== id);
      return NextResponse.json({ success: true, deleted: true, id });
    }
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
