import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/db";
import { Attendance } from "@/models/Attendance";
import { Employee } from "@/models/Employee";
import { AuditLog } from "@/models/AuditLog";
import { getCurrentUser } from "@/lib/auth";
import { getMockStore } from "@/lib/mock-db";
import {
  reconcileAllActiveMappings,
  syncLiveBiometricHardware,
  dispatchBiometricSyncThroughBridge,
  triggerAdmsCloudSync,
  getISTDateComponents,
} from "@/lib/biometric-sync";
import { classifyLoginTime, parseTimeToMinutes } from "@/lib/policies";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

function formatMinsTo12h(totalMins: number): string {
  const h24 = Math.floor(totalMins / 60) % 24;
  const m = totalMins % 60;
  const period = h24 >= 12 ? "pm" : "am";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, "0")}:${String(m).padStart(2, "0")} ${period}`;
}

function formatAttendanceRecord(r: any) {
  const loginClass = r.checkIn ? classifyLoginTime(r.checkIn) : null;
  const mappedStatus =
    r.status === "On Leave" ? "Leave" : r.status === "Half-day" ? "Half Day" : r.status || "Present";
  return {
    id: r._id.toString(),
    employeeId: r.employeeId,
    employeeName: r.employeeName || "Employee",
    department: r.department || "Operations",
    branch: r.branch || "Headquarters",
    date: r.date,
    shiftId: "SH-GEN",
    checkIn: r.checkIn || undefined,
    checkOut: r.checkOut || undefined,
    workedMinutes: r.totalHours ? Math.round(r.totalHours * 60) : 0,
    lateMinutes: loginClass ? loginClass.lateMinutes : r.status === "Late" ? 15 : 0,
    status: mappedStatus as any,
    source: (r.source || "Biometric") as any,
    confirmation: r.confirmation || "Confirmed",
    exception: r.exception || undefined,
    deviceUsed: r.deviceUsed || "eSSL K30 Pro - Main Office",
    correction: r.correction || {},
  };
}

export async function GET(req: NextRequest) {
  try {
    const session = await getCurrentUser();
    const isEmployee = session?.role === "employee" && session?.employeeId;

    const { searchParams } = new URL(req.url);
    const date = searchParams.get("date");
    const all = searchParams.get("all") === "true";

    const conn = await connectToDatabase();
    if (conn) {
      const query: any = {};
      if (!all && date && date !== "all") {
        query.date = date;
      }
      if (isEmployee) {
        query.employeeId = session.employeeId;
      }
      const rawRecords = await Attendance.find(query).sort({ date: -1, checkIn: 1 }).lean();
      const records = rawRecords.map(formatAttendanceRecord);
      return NextResponse.json(
        { success: true, records, date },
        { headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } }
      );
    } else {
      const store = getMockStore();
      let records = store.attendances;
      if (!all && date && date !== "all") {
        records = records.filter((a) => a.date === date);
      }
      if (isEmployee) {
        records = records.filter((r) => r.employeeId === session.employeeId);
      }
      return NextResponse.json(
        { success: true, records, date },
        { headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } }
      );
    }
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await getCurrentUser();
    const roleHeader = req.headers.get("x-user-role");
    const role = session?.role || (roleHeader === "super_admin" || roleHeader === "hr_admin" ? roleHeader : null);

    const body = await req.json();
    const { action } = body;

    if (action !== "sync_biometric" && !session && !role) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    if (action === "cloud_sync") {
      if (role !== "super_admin" && role !== "hr_admin") {
        return NextResponse.json(
          { error: "Forbidden. Only Super Admin or HR Admin can run Cloud Sync." },
          { status: 403 }
        );
      }

      const conn = await connectToDatabase();
      if (!conn) {
        return NextResponse.json(
          { error: "Database unavailable. Could not connect to MongoDB Atlas for Cloud Sync." },
          { status: 503 }
        );
      }

      const todayIst = getISTDateComponents(new Date()).dateStr;
      const targetDate =
        typeof body.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.date)
          ? body.date
          : todayIst;

      let startDate: string;
      let endDate: string;
      if (targetDate < todayIst) {
        const endDt = new Date(`${targetDate}T00:00:00Z`);
        endDt.setUTCDate(endDt.getUTCDate() + 2);
        const maxEnd = endDt.toISOString().slice(0, 10);
        startDate = targetDate;
        endDate = maxEnd > todayIst ? todayIst : maxEnd;
      } else {
        const startDt = new Date(`${todayIst}T00:00:00Z`);
        startDt.setUTCDate(startDt.getUTCDate() - 2);
        startDate = startDt.toISOString().slice(0, 10);
        endDate = todayIst;
      }

      const cloudSyncRes = await triggerAdmsCloudSync({
        startDate,
        endDate,
        timeoutMs: 21000,
      });

      const rawRecords = await Attendance.find({}).sort({ date: -1, checkIn: 1 });
      const records = rawRecords.map(formatAttendanceRecord);

      return NextResponse.json({
        success: cloudSyncRes.reached,
        reached: cloudSyncRes.reached,
        records,
        syncedFrom: "adms_cloud",
        message: cloudSyncRes.reached
          ? `Cloud Sync Complete: Pulled ${cloudSyncRes.processed} punch(es) from eSSL K30 Pro (${cloudSyncRes.updatedRecords} attendance record(s) reconciled).`
          : cloudSyncRes.error || "Cloud Sync queued; K30 Pro did not push within 21s.",
        summary: {
          processed: cloudSyncRes.processed,
          updatedRecords: cloudSyncRes.updatedRecords,
          startDate,
          endDate,
        },
      });
    }

    if (action === "sync_biometric") {
      const conn = await connectToDatabase();
      if (conn) {
        // Attempt live terminal connection
        const liveResult = await syncLiveBiometricHardware();
        if (liveResult.success) {
          const rawRecords = await Attendance.find({}).sort({ date: -1, checkIn: 1 });
          const records = rawRecords.map(formatAttendanceRecord);
          return NextResponse.json({
            success: true,
            records,
            message:
              liveResult.updatedRecords > 0
                ? `Synced ${liveResult.recentLogsChecked ?? liveResult.totalLogs} recent punches (${liveResult.updatedRecords} updated, ${liveResult.skippedOldLogs ?? 0} old skipped).`
                : `Already up to date (${liveResult.recentLogsChecked ?? 0} recent punches checked, ${liveResult.skippedOldLogs ?? 0} old skipped).`,
            summary: {
              processed: liveResult.recentLogsChecked ?? liveResult.totalLogs,
              skippedOld: liveResult.skippedOldLogs ?? 0,
              updatedRecords: liveResult.updatedRecords,
            },
          });
        }

        // If hardware is not directly reachable on LAN (e.g. running on Vercel cloud), trigger Office Biometric Bridge
        const bridgeResult = await dispatchBiometricSyncThroughBridge({
          action: "sync_biometric",
          requestedBy: session?.name || "Admin",
          timeoutMs: 12000,
        });

        if (bridgeResult.reached && bridgeResult.summary) {
          const s = bridgeResult.summary;
          const rawRecords = await Attendance.find({}).sort({ date: -1, checkIn: 1 });
          const records = rawRecords.map(formatAttendanceRecord);
          return NextResponse.json({
            success: true,
            records,
            syncedFrom: "office_bridge",
            terminalReachable: true,
            message:
              (s.updatedRecords ?? 0) > 0
                ? `Synced ${s.recentLogsChecked ?? s.totalLogs ?? 0} recent punches via Office Bridge (${s.updatedRecords} updated, ${s.skippedOldLogs ?? 0} old skipped).`
                : `Already up to date via Office Bridge (${s.recentLogsChecked ?? 0} recent punches checked, ${s.skippedOldLogs ?? 0} old skipped).`,
            summary: {
              processed: s.recentLogsChecked ?? s.totalLogs ?? 0,
              skippedOld: s.skippedOldLogs ?? 0,
              updatedRecords: s.updatedRecords ?? 0,
            },
          });
        }

        // Fallback: reconcile stored unresolved punches from MongoDB Atlas and inform user honestly
        const cloudResult = await reconcileAllActiveMappings();
        const rawRecords = await Attendance.find({}).sort({ date: -1, checkIn: 1 });
        const records = rawRecords.map(formatAttendanceRecord);
        const totalCount = await Attendance.countDocuments();
        return NextResponse.json({
          success: true,
          records,
          syncedFrom: "cloud_database",
          terminalReachable: false,
          message: cloudResult.updatedRecords > 0
            ? `Reconciled ${cloudResult.updatedRecords} attendance records from MongoDB (${totalCount} total). ${bridgeResult.error || ""}`
            : `Loaded ${records.length} stored records from MongoDB. Live machine not synced: ${bridgeResult.error || liveResult.error}`,
          summary: { processed: cloudResult.processedPunches, updatedRecords: cloudResult.updatedRecords },
        });
      }
      return NextResponse.json(
        { error: "Database unavailable. Could not connect to MongoDB Atlas for biometric sync." },
        { status: 503 }
      );
    }

    if (action === "manual_biometric") {
      const allowedRoles = ["super_admin", "hr_admin", "manager"];
      if (!role || !allowedRoles.includes(role)) {
        return NextResponse.json(
          { error: "Forbidden. Only Super Admin, HR Admin, or Manager can manually add biometric punches." },
          { status: 403 }
        );
      }

      const { employeeId, date: targetDate, checkIn, checkOut, reason } = body;
      if (!employeeId || !targetDate) {
        return NextResponse.json({ error: "Employee and date are required." }, { status: 400 });
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(targetDate))) {
        return NextResponse.json({ error: "Invalid date format. Expected YYYY-MM-DD." }, { status: 400 });
      }

      const inMins = checkIn ? parseTimeToMinutes(String(checkIn)) : null;
      const outMins = checkOut ? parseTimeToMinutes(String(checkOut)) : null;
      if (checkIn && inMins === null) {
        return NextResponse.json({ error: "Invalid check-in time format." }, { status: 400 });
      }
      if (checkOut && outMins === null) {
        return NextResponse.json({ error: "Invalid check-out time format." }, { status: 400 });
      }
      if (inMins === null && outMins === null) {
        return NextResponse.json({ error: "Provide Check-In or Check-Out time." }, { status: 400 });
      }
      if (inMins !== null && outMins !== null) {
        return NextResponse.json(
          { error: "Please submit either Check-In or Check-Out one at a time." },
          { status: 400 }
        );
      }

      const actorName = session?.name || role;
      const todayIst = getISTDateComponents(new Date()).dateStr;
      const conn = await connectToDatabase();

      if (conn) {
        const emp = await Employee.findOne({ employeeId }).lean();
        if (!emp) {
          return NextResponse.json({ error: `Employee ${employeeId} not found.` }, { status: 404 });
        }
        if (
          role === "manager" &&
          session?.employeeId &&
          emp.reportingManagerId !== session.employeeId &&
          emp.employeeId !== session.employeeId
        ) {
          return NextResponse.json(
            { error: "Forbidden. Managers can only add manual biometric entries for their team members." },
            { status: 403 }
          );
        }

        const existing = await Attendance.findOne({ employeeId, date: targetDate });
        const existingInMins = existing?.checkIn ? parseTimeToMinutes(existing.checkIn) : null;
        const existingOutMins = existing?.checkOut ? parseTimeToMinutes(existing.checkOut) : null;

        const finalInMins = inMins !== null ? inMins : existingInMins;
        const finalOutMins = outMins !== null ? outMins : existingOutMins;

        if (finalInMins !== null && finalOutMins !== null && finalOutMins <= finalInMins) {
          return NextResponse.json(
            { error: "Check-out time must be after check-in time." },
            { status: 400 }
          );
        }

        const finalCheckIn = finalInMins !== null ? formatMinsTo12h(finalInMins) : null;
        const finalCheckOut = finalOutMins !== null ? formatMinsTo12h(finalOutMins) : null;
        const totalHours =
          finalInMins !== null && finalOutMins !== null
            ? Math.round(((finalOutMins - finalInMins) / 60) * 10) / 10
            : 0;

        let computedStatus: "Present" | "Late" | "Half-day" = "Present";
        let exception = "";

        if (finalCheckIn && finalCheckOut) {
          const cls = classifyLoginTime(finalCheckIn);
          computedStatus = cls.status === "Half Day" ? "Half-day" : cls.status;
          if (totalHours > 0 && totalHours < 4.5) computedStatus = "Half-day";
        } else if (finalCheckOut && !finalCheckIn) {
          computedStatus = "Half-day";
          exception = "Missed Check-In";
        } else if (finalCheckIn && !finalCheckOut) {
          const cls = classifyLoginTime(finalCheckIn);
          computedStatus = cls.status === "Half Day" ? "Half-day" : cls.status;
          exception = targetDate < todayIst ? "Missed Check-Out" : "";
        }

        const saved = await Attendance.findOneAndUpdate(
          { employeeId, date: targetDate },
          {
            $set: {
              employeeId,
              employeeName: emp.name || "Employee",
              department: emp.department || "Operations",
              branch: emp.branch || "Headquarters",
              date: targetDate,
              checkIn: finalCheckIn,
              checkOut: finalCheckOut,
              totalHours,
              status: computedStatus,
              exception: exception || undefined,
              source: "Manual",
              confirmation: "Confirmed",
              deviceUsed: `Manual Entry (${actorName})`,
            },
          },
          { upsert: true, new: true }
        );

        try {
          await AuditLog.create({
            auditId: `AUD-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            user: actorName,
            userId: session?.employeeId || session?.userId || role,
            role,
            action: "Manual Biometric Entry",
            module: "Attendance",
            record: `${emp.name} (${employeeId}) · ${targetDate}`,
            outcome: "Success",
            details: `In: ${finalCheckIn || "—"} | Out: ${finalCheckOut || "—"}${reason ? ` | ${String(reason).trim()}` : ""}`,
          });
        } catch {}

        const rawRecords = await Attendance.find({}).sort({ date: -1, checkIn: 1 }).lean();
        const records = rawRecords.map(formatAttendanceRecord);

        return NextResponse.json({
          success: true,
          record: formatAttendanceRecord(saved),
          records,
          message: `Manual biometric entry saved for ${emp.name} (${targetDate}).`,
        });
      } else {
        const store = getMockStore();
        const finalCheckIn = inMins !== null ? formatMinsTo12h(inMins) : undefined;
        const finalCheckOut = outMins !== null ? formatMinsTo12h(outMins) : undefined;
        if (inMins !== null && outMins !== null && outMins <= inMins) {
          return NextResponse.json({ error: "Check-out time must be after check-in time." }, { status: 400 });
        }
        const idx = store.attendances.findIndex((a: any) => a.employeeId === employeeId && a.date === targetDate);
        const rec = {
          _id: idx >= 0 ? store.attendances[idx]._id : `att-${Date.now()}`,
          employeeId,
          employeeName: employeeId,
          department: "Operations",
          date: targetDate,
          checkIn: finalCheckIn,
          checkOut: finalCheckOut,
          totalHours: inMins !== null && outMins !== null ? Math.round(((outMins - inMins) / 60) * 10) / 10 : 0,
          status: "Present",
          source: "Manual",
          confirmation: "Confirmed",
          branch: "Headquarters",
        };
        if (idx >= 0) store.attendances[idx] = rec;
        else store.attendances.unshift(rec);
        return NextResponse.json({ success: true, record: rec });
      }
    }

    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const session = await getCurrentUser();
    if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const body = await req.json();
    const { attendanceId, action, requestedCheckIn, requestedCheckOut, reason, decisionNote } = body;

    const conn = await connectToDatabase();
    if (conn) {
      const record = await Attendance.findById(attendanceId);
      if (!record) return NextResponse.json({ error: "Record not found" }, { status: 404 });

      if (action === "request_correction") {
        record.correction = {
          status: "Pending",
          requestedCheckIn,
          requestedCheckOut,
          reason,
          submittedAt: new Date(),
        };
        await record.save();
      } else if (action === "approve_correction") {
        if (record.correction?.requestedCheckIn) record.checkIn = record.correction.requestedCheckIn;
        if (record.correction?.requestedCheckOut) record.checkOut = record.correction.requestedCheckOut;
        record.status = "Present";
        record.confirmation = "Confirmed";
        if (record.correction) {
          record.correction.status = "Approved";
          record.correction.reviewedBy = session.name;
          record.correction.reviewNote = decisionNote;
          record.correction.reviewedAt = new Date();
        }
        await record.save();
      } else if (action === "advance_confirmation") {
        if (record.confirmation === "Awaiting Employee") record.confirmation = "Awaiting Manager";
        else if (record.confirmation === "Awaiting Manager") record.confirmation = "Awaiting HR";
        else if (record.confirmation === "Awaiting HR") record.confirmation = "Confirmed";
        await record.save();
      }
      return NextResponse.json({ success: true, record });
    } else {
      const store = getMockStore();
      const rec = store.attendances.find((a) => a._id === attendanceId);
      if (rec) {
        if (action === "advance_confirmation") {
          if (rec.confirmation === "Awaiting Employee") rec.confirmation = "Awaiting Manager";
          else if (rec.confirmation === "Awaiting Manager") rec.confirmation = "Awaiting HR";
          else if (rec.confirmation === "Awaiting HR") rec.confirmation = "Confirmed";
        } else if (action === "approve_correction") {
          rec.status = "Present";
          rec.confirmation = "Confirmed";
        }
      }
      return NextResponse.json({ success: true, record: rec || {} });
    }
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}
