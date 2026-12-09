import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/db";
import { ResignationModel } from "@/models/Resignation";
import { Employee } from "@/models/Employee";
import { User } from "@/models/User";
import { Notification } from "@/models/Notification";
import { AuditLog } from "@/models/AuditLog";
import { resolveRequestActor } from "@/lib/auth";
import { generateAndVerifyExperienceLetter } from "@/lib/onboarding-letters";

export const dynamic = "force-dynamic";

function mapResignation(doc: any) {
  return {
    id: doc.resignationId || doc._id?.toString(),
    employeeId: doc.employeeId,
    employeeName: doc.employeeName,
    designation: doc.designation,
    department: doc.department,
    branch: doc.branch,
    resignationDate: doc.resignationDate,
    lastWorkingDay: doc.lastWorkingDay,
    noticeDays: Number(doc.noticeDays ?? 30),
    reason: doc.reason,
    reasonCategory: doc.reasonCategory,
    handoverColleagueId: doc.handoverColleagueId,
    personalPhone: doc.personalPhone,
    personalEmail: doc.personalEmail,
    comments: doc.comments,
    managerApproval: doc.managerApproval || "Pending",
    hrApproval: doc.hrApproval || "Pending",
    approvedBy: doc.approvedBy,
    approvedAt: doc.approvedAt ? new Date(doc.approvedAt).toISOString() : undefined,
    rejectionReason: doc.rejectionReason,
    experienceLetterDocId: doc.experienceLetterDocId,
    handoverDone: Boolean(doc.handoverDone),
    assetReturnDone: Boolean(doc.assetReturnDone),
    documentClearance: Boolean(doc.documentClearance),
    financeClearance: Boolean(doc.financeClearance),
    settlementDone: Boolean(doc.settlementDone),
    accountDeactivated: Boolean(doc.accountDeactivated),
    status: doc.status || "In Notice",
  };
}

export async function GET(req: NextRequest) {
  try {
    const actor = await resolveRequestActor(req);
    if (!actor) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const conn = await connectToDatabase();
    if (!conn) {
      return NextResponse.json({ success: true, resignations: [] });
    }

    const callerEmpId = actor.employeeId || actor.userId;
    const callerEmp = callerEmpId ? await Employee.findOne({ employeeId: callerEmpId }, "status").lean() : null;
    const isResignedCaller = actor.role !== "super_admin" && (callerEmp as any)?.status === "Resigned";

    let query: Record<string, any> = {};
    if (isResignedCaller || actor.role === "employee") {
      query = { employeeId: callerEmpId };
    } else if (actor.role === "manager") {
      const teamEmps = await Employee.find({ managerId: callerEmpId }, "employeeId").lean();
      const ids = Array.from(new Set([callerEmpId, ...teamEmps.map((e: any) => e.employeeId)]));
      query = { employeeId: { $in: ids } };
    }

    const rows = await ResignationModel.find(query).sort({ createdAt: -1 }).lean();
    return NextResponse.json({
      success: true,
      resignations: rows.map(mapResignation),
    });
  } catch (error: any) {
    console.error("[Resignations GET Error]", error);
    return NextResponse.json({ error: error.message || "Failed to load resignations" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const actor = await resolveRequestActor(req);
    if (!actor) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const body = await req.json();
    const callerEmpId = actor.employeeId || actor.userId;
    const isAdminOrHr = actor.role === "super_admin" || actor.role === "hr_admin";
    const targetEmpId = isAdminOrHr ? String(body.employeeId || callerEmpId || "").trim() : String(callerEmpId || "").trim();

    if (!targetEmpId) {
      return NextResponse.json({ error: "Employee ID is required to submit a resignation request." }, { status: 400 });
    }

    const resignationDate = String(body.resignationDate || "").trim();
    const lastWorkingDay = String(body.lastWorkingDay || "").trim();
    const reason = String(body.reason || "").trim();

    if (!resignationDate || !lastWorkingDay || reason.length < 4) {
      return NextResponse.json(
        { error: "Resignation date, last working day, and a detailed reason are required." },
        { status: 400 }
      );
    }

    const conn = await connectToDatabase();
    if (!conn) {
      return NextResponse.json({ error: "Database connection required." }, { status: 503 });
    }

    const emp = await Employee.findOne({ employeeId: targetEmpId });
    if (!emp) {
      return NextResponse.json({ error: `Employee ${targetEmpId} not found.` }, { status: 404 });
    }
    if (emp.status === "Inactive" || (emp.status as string) === "Resigned") {
      return NextResponse.json(
        { error: "This employee is already separated/inactive." },
        { status: 400 }
      );
    }

    const existingPending = await ResignationModel.findOne({
      employeeId: targetEmpId,
      hrApproval: "Pending",
      status: { $nin: ["Rejected", "Withdrawn"] },
    });
    if (existingPending) {
      return NextResponse.json(
        { error: "A resignation request for this employee is already pending HR review." },
        { status: 409 }
      );
    }

    const noticeDays = Math.max(
      1,
      Number(body.noticeDays) ||
        Math.round((new Date(lastWorkingDay).getTime() - new Date(resignationDate).getTime()) / 86400000) ||
        30
    );

    const count = await ResignationModel.countDocuments();
    const resignationId = `RES-${String(count + 1).padStart(3, "0")}-${Date.now().toString().slice(-4)}`;

    const created = await ResignationModel.create({
      resignationId,
      employeeId: emp.employeeId,
      employeeName: emp.name,
      designation: emp.designation,
      department: emp.department,
      branch: emp.branch,
      resignationDate,
      lastWorkingDay,
      noticeDays,
      reason,
      reasonCategory: body.reasonCategory || undefined,
      handoverColleagueId: body.handoverColleagueId || undefined,
      personalPhone: body.personalPhone || emp.phone || undefined,
      personalEmail: body.personalEmail || emp.personalEmail || undefined,
      comments: body.comments || undefined,
      managerApproval: isAdminOrHr ? "Approved" : "Pending",
      hrApproval: "Pending",
      handoverDone: false,
      assetReturnDone: false,
      documentClearance: false,
      financeClearance: false,
      settlementDone: false,
      accountDeactivated: false,
      status: "In Notice",
      submittedBy: actor.name || emp.name,
    });

    // Move employee into On Notice status while awaiting HR approval
    if ((emp.status as string) !== "On Notice") {
      emp.status = "On Notice" as any;
      await emp.save();
    }

    // Notify HR Admin & Super Admin immediately
    const ts = new Date().toISOString().slice(0, 16).replace("T", " ");
    try {
      await Notification.create({
        title: `Resignation Request Submitted — ${emp.name}`,
        description: `${emp.name} (${emp.employeeId} · ${emp.designation}) submitted a resignation request with last working day ${lastWorkingDay}. Review & approve in Onboarding & Exit to auto-issue their HR-verified Experience Letter.`,
        category: "Onboarding",
        type: "warning",
        priority: "High",
        link: "/onboarding?tab=exits",
        targetRole: "hr_admin",
        read: false,
        readBy: [],
        timestamp: ts,
      });
    } catch {}

    try {
      await AuditLog.create({
        auditId: `AU-${Date.now()}`,
        user: actor.name || emp.name,
        userId: actor.userId,
        role: actor.role,
        action: "Submitted Resignation Request",
        module: "Onboarding",
        record: `${emp.employeeId} - ${emp.name} (${resignationId})`,
        outcome: "Success",
        details: `LWD: ${lastWorkingDay} · Reason: ${reason}`,
      });
    } catch {}

    return NextResponse.json(
      { success: true, resignation: mapResignation(created) },
      { status: 201 }
    );
  } catch (error: any) {
    console.error("[Resignations POST Error]", error);
    return NextResponse.json({ error: error.message || "Failed to submit resignation" }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const actor = await resolveRequestActor(req);
    if (!actor) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const body = await req.json();
    const { id, action, reason } = body;
    if (!id || !action) {
      return NextResponse.json({ error: "Resignation id and action are required." }, { status: 400 });
    }

    const conn = await connectToDatabase();
    if (!conn) {
      return NextResponse.json({ error: "Database connection required." }, { status: 503 });
    }

    const resDoc = await ResignationModel.findOne({ resignationId: id });
    if (!resDoc) {
      return NextResponse.json({ error: `Resignation ${id} not found.` }, { status: 404 });
    }

    const isHrOrAdmin = actor.role === "super_admin" || actor.role === "hr_admin";
    const isManager = actor.role === "manager";

    if (action === "approve_manager") {
      if (!isManager && !isHrOrAdmin) {
        return NextResponse.json({ error: "Only Manager or HR Admin can approve." }, { status: 403 });
      }
      resDoc.managerApproval = "Approved";
      await resDoc.save();
      return NextResponse.json({ success: true, resignation: mapResignation(resDoc) });
    }

    if (!isHrOrAdmin) {
      return NextResponse.json(
        { error: "Only HR Admin or Super Admin can approve or reject resignation requests." },
        { status: 403 }
      );
    }

    const emp = await Employee.findOne({ employeeId: resDoc.employeeId });
    if (!emp) {
      return NextResponse.json({ error: `Employee ${resDoc.employeeId} not found.` }, { status: 404 });
    }

    const now = new Date();
    const ts = now.toISOString().slice(0, 16).replace("T", " ");

    if (action === "approve_hr") {
      resDoc.hrApproval = "Approved";
      if (resDoc.managerApproval === "Pending") {
        resDoc.managerApproval = "Approved";
      }
      resDoc.approvedBy = actor.name || "HR Admin";
      resDoc.approvedAt = now;
      resDoc.documentClearance = true;
      resDoc.status = "Cleared";
      // Keep portal login active so the resigned employee can access Payslips & Documents only
      resDoc.accountDeactivated = false;

      // Mark employee status as Resigned
      emp.status = "Resigned" as any;
      await emp.save();

      // Ensure linked User remains active (restricted via role/status gating to /payroll & /documents)
      const targetEmail = (emp.workEmail || emp.email || "").toLowerCase().trim();
      await User.updateMany(
        {
          $or: [
            { employeeId: emp.employeeId },
            ...(targetEmail ? [{ email: targetEmail }] : []),
          ],
        },
        { $set: { isActive: true } }
      );

      // Automatically generate, auto-verify as HR, and attach formal Experience Letter to employee Documents
      const { document: expDoc, docId: expDocId } = await generateAndVerifyExperienceLetter({
        emp,
        resignationDate: resDoc.resignationDate,
        lastWorkingDay: resDoc.lastWorkingDay,
        approvedBy: actor.name || "HR Admin",
        actorUserId: actor.userId,
        actorRole: actor.role,
      });

      resDoc.experienceLetterDocId = expDocId;
      await resDoc.save();

      try {
        await Notification.create({
          title: "Resignation Approved — Experience Letter Issued",
          description: `Your resignation request (${resDoc.resignationId}) has been approved by ${actor.name || "HR"}. Your HR-verified Formal Experience Letter is now attached in Documents. Your portal access is restricted to Payslips and Documents.`,
          category: "Documents",
          type: "success",
          priority: "High",
          link: "/documents",
          targetUserId: emp.employeeId,
          targetRole: "employee",
          read: false,
          readBy: [],
          timestamp: ts,
        });
      } catch {}

      try {
        await AuditLog.create({
          auditId: `AU-${Date.now()}`,
          user: actor.name || "HR Admin",
          userId: actor.userId,
          role: actor.role,
          action: "Approved Resignation & Restricted Account to Payslips/Documents",
          module: "Onboarding",
          record: `${emp.employeeId} - ${emp.name} (${resDoc.resignationId})`,
          outcome: "Success",
          details: `Auto-generated & HR-verified Experience Letter ${expDocId}; restricted account to /payroll & /documents`,
        });
      } catch {}

      return NextResponse.json({
        success: true,
        resignation: mapResignation(resDoc),
        experienceLetterDocId: expDocId,
        experienceDocument: expDoc,
      });
    }

    if (action === "reject_hr") {
      resDoc.hrApproval = "Rejected";
      resDoc.status = "Rejected";
      resDoc.rejectionReason = String(reason || "Rejected by HR").trim();
      resDoc.approvedBy = actor.name || "HR Admin";
      resDoc.approvedAt = now;
      await resDoc.save();

      if ((emp.status as string) === "On Notice") {
        emp.status = "Active";
        await emp.save();
      }

      try {
        await Notification.create({
          title: "Resignation Request Declined",
          description: `Your resignation request (${resDoc.resignationId}) was declined by ${actor.name || "HR"}${resDoc.rejectionReason ? `: ${resDoc.rejectionReason}` : "."}`,
          category: "Onboarding",
          type: "info",
          priority: "High",
          link: "/dashboard",
          targetUserId: emp.employeeId,
          targetRole: "employee",
          read: false,
          readBy: [],
          timestamp: ts,
        });
      } catch {}

      try {
        await AuditLog.create({
          auditId: `AU-${Date.now()}`,
          user: actor.name || "HR Admin",
          userId: actor.userId,
          role: actor.role,
          action: "Rejected Resignation Request",
          module: "Onboarding",
          record: `${emp.employeeId} - ${emp.name} (${resDoc.resignationId})`,
          outcome: "Success",
          reason: resDoc.rejectionReason,
        });
      } catch {}

      return NextResponse.json({ success: true, resignation: mapResignation(resDoc) });
    }

    if (action === "toggle_clearance") {
      const { field, value } = body;
      const allowed = new Set([
        "handoverDone",
        "assetReturnDone",
        "documentClearance",
        "financeClearance",
        "settlementDone",
      ]);
      if (!allowed.has(field)) {
        return NextResponse.json({ error: "Invalid clearance field." }, { status: 400 });
      }
      (resDoc as any)[field] = Boolean(value);
      if (resDoc.settlementDone && resDoc.hrApproval === "Approved") {
        resDoc.status = "Settled";
      }
      await resDoc.save();
      return NextResponse.json({ success: true, resignation: mapResignation(resDoc) });
    }

    return NextResponse.json({ error: "Unsupported resignation action." }, { status: 400 });
  } catch (error: any) {
    console.error("[Resignations PATCH Error]", error);
    return NextResponse.json({ error: error.message || "Failed to update resignation" }, { status: 500 });
  }
}
