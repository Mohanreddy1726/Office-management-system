import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/db";
import { ShiftModel } from "@/models/Shift";
import { AuditLog } from "@/models/AuditLog";
import { getCurrentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

const DEFAULT_SHIFTS = [
  {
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
  },
];

let shiftsSeededChecked = false;

function mapShiftDoc(s: any) {
  return {
    id: s.shiftId || s.id || String(s._id),
    name: s.name || "General Shift",
    start: s.start || "10:00",
    end: s.end || "18:30",
    breakMinutes: Number(s.breakMinutes ?? 60),
    graceMinutes: Number(s.graceMinutes ?? 10),
    weeklyOffs: Array.isArray(s.weeklyOffs) ? s.weeklyOffs : ["Sunday"],
    minFullDayHours: Number(s.minFullDayHours ?? 8.5),
    minHalfDayHours: Number(s.minHalfDayHours ?? 4),
    overtimeEligible: Boolean(s.overtimeEligible),
    branches:
      Array.isArray(s.branches) && s.branches.length > 0
        ? s.branches
        : ["Hyderabad", "Warangal", "Vijayawada", "Visakhapatnam"],
    overnight: Boolean(s.overnight),
  };
}

async function ensureDefaultShifts() {
  if (shiftsSeededChecked) return;
  try {
    const count = await ShiftModel.countDocuments();
    if (count === 0) {
      await ShiftModel.insertMany(
        DEFAULT_SHIFTS.map((s) => ({
          shiftId: s.id,
          name: s.name,
          start: s.start,
          end: s.end,
          breakMinutes: s.breakMinutes,
          graceMinutes: s.graceMinutes,
          weeklyOffs: s.weeklyOffs,
          minFullDayHours: s.minFullDayHours,
          minHalfDayHours: s.minHalfDayHours,
          overtimeEligible: s.overtimeEligible,
          branches: s.branches,
          overnight: s.overnight,
          updatedBy: "System",
        })),
        { ordered: false }
      ).catch(() => {});
    }
    shiftsSeededChecked = true;
  } catch {
    // Non-fatal; retry on next request
  }
}

export async function GET() {
  try {
    const session = await getCurrentUser();
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const conn = await connectToDatabase();
    if (!conn) {
      return NextResponse.json(
        { success: true, shifts: DEFAULT_SHIFTS },
        { headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } }
      );
    }

    await ensureDefaultShifts();
    const docs = await ShiftModel.find().sort({ createdAt: 1 }).lean();
    const shifts = docs.map(mapShiftDoc);

    return NextResponse.json(
      { success: true, shifts },
      { headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } }
    );
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await getCurrentUser();
    if (!session) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (session.role !== "super_admin" && session.role !== "hr_admin") {
      return NextResponse.json(
        { error: "Only Super Admin or HR Admin can modify shifts." },
        { status: 403 }
      );
    }

    const body = await req.json();
    const action = String(body.action || "update").trim();
    const conn = await connectToDatabase();
    if (!conn) {
      return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
    }

    await ensureDefaultShifts();

    if (action === "delete") {
      const shiftId = String(body.id || "").trim();
      if (!shiftId || shiftId === "SH-GEN") {
        return NextResponse.json(
          { error: "Default General Shift cannot be deleted." },
          { status: 400 }
        );
      }
      await ShiftModel.deleteOne({ shiftId });
      await AuditLog.create({
        user: session.email || session.userId,
        role: session.role,
        action: "Deleted shift",
        module: "Attendance",
        details: shiftId,
        status: "Success",
      }).catch(() => {});

      const docs = await ShiftModel.find().sort({ createdAt: 1 }).lean();
      return NextResponse.json({ success: true, shifts: docs.map(mapShiftDoc) });
    }

    if (action === "create") {
      const shiftId = String(body.id || `SH-${Date.now()}`).trim();
      const s = body.shift || body;
      const created = await ShiftModel.create({
        shiftId,
        name: String(s.name || "New Shift").trim(),
        start: String(s.start || "10:00"),
        end: String(s.end || "18:30"),
        breakMinutes: Number(s.breakMinutes ?? 60),
        graceMinutes: Number(s.graceMinutes ?? 10),
        weeklyOffs: Array.isArray(s.weeklyOffs) ? s.weeklyOffs : ["Sunday"],
        minFullDayHours: Number(s.minFullDayHours ?? 8.5),
        minHalfDayHours: Number(s.minHalfDayHours ?? 4),
        overtimeEligible: Boolean(s.overtimeEligible),
        branches: Array.isArray(s.branches) ? s.branches : ["Hyderabad"],
        overnight: Boolean(s.overnight),
        updatedBy: session.email || session.userId,
      });

      await AuditLog.create({
        user: session.email || session.userId,
        role: session.role,
        action: "Created shift",
        module: "Attendance",
        details: `${created.name} (${created.start}-${created.end})`,
        status: "Success",
      }).catch(() => {});

      const docs = await ShiftModel.find().sort({ createdAt: 1 }).lean();
      return NextResponse.json({
        success: true,
        shift: mapShiftDoc(created),
        shifts: docs.map(mapShiftDoc),
      });
    }

    // action === "update"
    const shiftId = String(body.id || "SH-GEN").trim();
    const patch = body.patch || body.shift || {};
    const updateSet: Record<string, any> = { updatedBy: session.email || session.userId };
    if (patch.name !== undefined) updateSet.name = String(patch.name).trim();
    if (patch.start !== undefined) updateSet.start = String(patch.start);
    if (patch.end !== undefined) updateSet.end = String(patch.end);
    if (patch.breakMinutes !== undefined) updateSet.breakMinutes = Number(patch.breakMinutes);
    if (patch.graceMinutes !== undefined) updateSet.graceMinutes = Number(patch.graceMinutes);
    if (patch.weeklyOffs !== undefined) updateSet.weeklyOffs = patch.weeklyOffs;
    if (patch.minFullDayHours !== undefined) updateSet.minFullDayHours = Number(patch.minFullDayHours);
    if (patch.minHalfDayHours !== undefined) updateSet.minHalfDayHours = Number(patch.minHalfDayHours);
    if (patch.overtimeEligible !== undefined) updateSet.overtimeEligible = Boolean(patch.overtimeEligible);
    if (patch.branches !== undefined) updateSet.branches = patch.branches;
    if (patch.overnight !== undefined) updateSet.overnight = Boolean(patch.overnight);

    const updated = await ShiftModel.findOneAndUpdate(
      { shiftId },
      { $set: updateSet, $setOnInsert: { shiftId } },
      { new: true, upsert: true }
    ).lean();

    await AuditLog.create({
      user: session.email || session.userId,
      role: session.role,
      action: "Updated shift",
      module: "Attendance",
      details: `${updated?.name || shiftId} (${updated?.start || ""}-${updated?.end || ""})`,
      status: "Success",
    }).catch(() => {});

    const docs = await ShiftModel.find().sort({ createdAt: 1 }).lean();
    return NextResponse.json({
      success: true,
      shift: mapShiftDoc(updated),
      shifts: docs.map(mapShiftDoc),
    });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
