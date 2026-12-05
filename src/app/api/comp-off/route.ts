import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/db";
import { CompOffRequest, LeaveBalance } from "@/models/Leave";
import { Employee } from "@/models/Employee";
import { Notification } from "@/models/Notification";
import { AuditLog } from "@/models/AuditLog";
import { resolveRequestActor } from "@/lib/auth";

export const dynamic = "force-dynamic";

function formatCompOff(r: any) {
  const id = r._id ? r._id.toString() : String(r.id || "");
  return {
    id,
    _id: id,
    employeeId: r.employeeId,
    employeeName: r.employeeName || "Employee",
    department: r.department || "Operations",
    branch: r.branch || "Headquarters",
    workedDate: r.workedDate,
    days: Number(r.days) || 1,
    dayType: r.dayType || "Sunday / Week Off",
    reason: r.reason || "",
    status: r.status || "Pending",
    decisionNote: r.decisionNote,
    reviewedBy: r.reviewedBy,
    reviewedAt: r.reviewedAt ? new Date(r.reviewedAt).toISOString().slice(0, 16).replace("T", " ") : undefined,
    createdAt: r.createdAt ? new Date(r.createdAt).toISOString().slice(0, 10) : undefined,
  };
}

export async function GET(req: NextRequest) {
  try {
    const actor = await resolveRequestActor(req);
    const isEmployee = actor?.role === "employee" && Boolean(actor?.employeeId);
    const currentEmpId = actor?.employeeId || actor?.userId;

    const conn = await connectToDatabase();
    if (!conn) {
      return NextResponse.json({ success: true, requests: [], compOffBalances: {} });
    }

    const reqQuery: any = {};
    if (isEmployee && currentEmpId) {
      reqQuery.employeeId = currentEmpId;
    }

    const [docs, balances] = await Promise.all([
      CompOffRequest.find(reqQuery).sort({ createdAt: -1 }).lean(),
      LeaveBalance.find(isEmployee && currentEmpId ? { employeeId: currentEmpId } : {}).lean(),
    ]);

    const compOffBalances: Record<string, { total: number; used: number; remaining: number }> = {};
    for (const b of balances as any[]) {
      compOffBalances[b.employeeId] = {
        total: b.compOff?.total ?? 0,
        used: b.compOff?.used ?? 0,
        remaining: b.compOff?.remaining ?? 0,
      };
    }

    return NextResponse.json(
      {
        success: true,
        requests: docs.map(formatCompOff),
        compOffBalances,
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
    const employeeId = String(body.employeeId || actor.employeeId || actor.userId || "").trim();
    const workedDate = String(body.workedDate || "").trim();
    const days = Number(body.days) === 0.5 ? 0.5 : 1;
    const dayType = ["Sunday / Week Off", "Public Holiday", "Compensational Work"].includes(body.dayType)
      ? body.dayType
      : "Sunday / Week Off";
    const reason = String(body.reason || "").trim();

    if (!employeeId) {
      return NextResponse.json({ error: "Employee ID is required." }, { status: 400 });
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(workedDate)) {
      return NextResponse.json({ error: "Valid worked date (YYYY-MM-DD) is required." }, { status: 400 });
    }
    if (reason.length < 4) {
      return NextResponse.json({ error: "Please describe the compensational work done (min 4 characters)." }, { status: 400 });
    }

    const conn = await connectToDatabase();
    if (!conn) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }

    const duplicate = await CompOffRequest.findOne({
      employeeId,
      workedDate,
      status: { $ne: "Rejected" },
    }).lean();
    if (duplicate) {
      return NextResponse.json(
        { error: `A Comp-Off request for ${workedDate} already exists (${duplicate.status}).` },
        { status: 409 }
      );
    }

    const emp = await Employee.findOne({ employeeId }).lean();
    const empName = emp?.name || actor.name || "Employee";
    const empDept = emp?.department || "Operations";
    const empBranch = emp?.branch || "Headquarters";

    const doc = await CompOffRequest.create({
      employeeId,
      employeeName: empName,
      department: empDept,
      branch: empBranch,
      workedDate,
      days,
      dayType,
      reason,
      status: "Pending",
      timeline: [
        {
          stage: "Requested",
          actor: empName,
          at: new Date(),
          note: `${days}d Comp-Off requested for ${dayType} work on ${workedDate}`,
        },
      ],
    });

    await Notification.create({
      id: `NT-CO-${Date.now()}`,
      title: `Comp-Off Request: ${empName}`,
      message: `${empName} requested +${days} Comp-Off credit for ${dayType} work on ${workedDate}.`,
      description: reason,
      category: "Approvals",
      type: "info",
      priority: "Normal",
      targetRole: "manager",
      link: "/leave?tab=compoff",
      read: false,
      timestamp: new Date().toISOString().slice(0, 16).replace("T", " "),
    }).catch(() => {});

    await AuditLog.create({
      auditId: `AU-${Date.now()}`,
      user: actor.name || empName,
      userId: actor.userId || employeeId,
      role: actor.role || "employee",
      action: "Requested Comp-Off Credit",
      module: "Leave",
      record: `${empName} (${employeeId}) · ${workedDate} (+${days}d)`,
      outcome: "Success",
      details: `${dayType} | ${reason}`,
    }).catch(() => {});

    return NextResponse.json({ success: true, request: formatCompOff(doc) });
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

    if (!["manager", "hr_admin", "super_admin"].includes(actor.role)) {
      return NextResponse.json(
        { error: "Forbidden. Only Manager, HR Admin, or Super Admin can approve/reject Comp-Off requests." },
        { status: 403 }
      );
    }

    const body = await req.json();
    const targetId = String(body.id || body.requestId || "").trim();
    const decision = body.decision === "Rejected" ? "Rejected" : "Approved";
    const noteText =
      String(body.note || body.decisionNote || "").trim() ||
      (decision === "Approved" ? `Approved by ${actor.name}` : "");

    if (!targetId || !mongoose.Types.ObjectId.isValid(targetId)) {
      return NextResponse.json({ error: "Valid Comp-Off request ID is required." }, { status: 400 });
    }
    if (decision === "Rejected" && noteText.length < 3) {
      return NextResponse.json({ error: "Please provide a reason for rejecting Comp-Off." }, { status: 400 });
    }

    const conn = await connectToDatabase();
    if (!conn) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }

    const doc = await CompOffRequest.findById(targetId);
    if (!doc) {
      return NextResponse.json({ error: "Comp-Off request not found." }, { status: 404 });
    }

    if (actor.role !== "super_admin" && actor.employeeId && actor.employeeId === doc.employeeId) {
      return NextResponse.json({ error: "You cannot approve your own Comp-Off request." }, { status: 403 });
    }

    const prevStatus = doc.status;
    doc.status = decision;
    doc.decisionNote = noteText;
    doc.reviewedBy = actor.name || "Admin";
    doc.reviewedAt = new Date();
    doc.timeline.push({
      stage: decision,
      actor: actor.name || "Admin",
      at: new Date(),
      note: noteText,
    });
    await doc.save();

    // Update LeaveBalance.compOff idempotently
    let bal = await LeaveBalance.findOne({ employeeId: doc.employeeId });
    if (!bal) {
      bal = await LeaveBalance.create({ employeeId: doc.employeeId });
    }
    const creditDays = Number(doc.days) || 1;
    if (decision === "Approved" && prevStatus !== "Approved") {
      bal.compOff.total = (bal.compOff.total || 0) + creditDays;
      bal.compOff.remaining = Math.max(0, bal.compOff.total - (bal.compOff.used || 0));
      await bal.save();
    } else if (decision === "Rejected" && prevStatus === "Approved") {
      bal.compOff.total = Math.max(0, (bal.compOff.total || 0) - creditDays);
      bal.compOff.remaining = Math.max(0, bal.compOff.total - (bal.compOff.used || 0));
      await bal.save();
    }

    await Notification.create({
      id: `NT-CODEC-${Date.now()}`,
      title: `Comp-Off Request ${decision}`,
      message: `Your Comp-Off request for ${doc.workedDate} (+${creditDays}d) was ${decision.toLowerCase()} by ${actor.name}.${noteText ? ` Note: ${noteText}` : ""}`,
      description: noteText || decision,
      category: "Approvals",
      type: decision === "Approved" ? "success" : "warning",
      priority: "Normal",
      targetRole: "employee",
      targetEmployeeId: doc.employeeId,
      link: "/leave?tab=compoff",
      read: false,
      timestamp: new Date().toISOString().slice(0, 16).replace("T", " "),
    }).catch(() => {});

    await AuditLog.create({
      auditId: `AU-${Date.now()}`,
      user: actor.name || "Admin",
      userId: actor.userId || "ADM-001",
      role: actor.role,
      action: `Comp-Off ${decision}`,
      module: "Leave",
      record: `${doc.employeeName} (${doc.employeeId}) · ${doc.workedDate} (+${creditDays}d)`,
      outcome: "Success",
      details: noteText,
    }).catch(() => {});

    return NextResponse.json({
      success: true,
      request: formatCompOff(doc),
      balance: {
        total: bal.compOff.total,
        used: bal.compOff.used,
        remaining: bal.compOff.remaining,
      },
    });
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
    if (!id || !mongoose.Types.ObjectId.isValid(id)) {
      return NextResponse.json({ error: "Valid Comp-Off ID is required" }, { status: 400 });
    }
    const conn = await connectToDatabase();
    if (conn) {
      const existing = await CompOffRequest.findById(id);
      if (!existing) {
        return NextResponse.json({ error: "Not found" }, { status: 404 });
      }
      if (actor.role === "employee" && existing.status !== "Pending") {
        return NextResponse.json({ error: "Processed Comp-Off requests cannot be deleted." }, { status: 403 });
      }
      await CompOffRequest.findByIdAndDelete(id);
    }
    return NextResponse.json({ success: true });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
