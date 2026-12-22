import { NextRequest, NextResponse } from "next/server";
import mongoose from "mongoose";
import { connectToDatabase } from "@/lib/db";
import { Attendance, AttendanceCorrectionModel } from "@/models/Attendance";
import { Employee } from "@/models/Employee";
import { AuditLog } from "@/models/AuditLog";
import { resolveRequestActor } from "@/lib/auth";
import { getMockStore } from "@/lib/mock-db";
import {
  reconcileAllActiveMappings,
  syncLiveBiometricHardware,
  dispatchBiometricSyncThroughBridge,
  executeManualCloudSync,
  getISTDateComponents,
} from "@/lib/biometric-sync";
import { classifyLoginTime, computeWorkedMinutes, minutesToExactHours, parseTimeToMinutes } from "@/lib/policies";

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
    workedMinutes: computeWorkedMinutes(r.checkIn, r.checkOut, r.totalHours),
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
    const actor = await resolveRequestActor(req);
    const isEmployee = actor?.role === "employee" && actor?.employeeId;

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
        query.employeeId = actor.employeeId;
      }
      const corrQuery: any = {};
      if (isEmployee) {
        corrQuery.employeeId = actor.employeeId;
      }
      const [rawRecords, rawCorrections] = await Promise.all([
        Attendance.find(query).sort({ date: -1, checkIn: 1 }).lean(),
        AttendanceCorrectionModel.find(corrQuery).sort({ createdAt: -1 }).lean(),
      ]);
      const records = rawRecords.map(formatAttendanceRecord);
      const corrections = rawCorrections.map((c: any) => ({
        id: c._id.toString(),
        employeeId: c.employeeId,
        date: c.date,
        correctionTarget: c.correctionTarget || "both",
        originalIn: c.originalIn || undefined,
        originalOut: c.originalOut || undefined,
        requestedIn: c.requestedIn || undefined,
        requestedOut: c.requestedOut || undefined,
        diffSummary: c.diffSummary || undefined,
        reason: c.reason,
        correctionType: c.correctionType,
        workMode: c.workMode,
        ticketRef: c.ticketRef,
        submittedBy: c.submittedBy,
        submittedAt: c.submittedAt,
        status: c.status,
        decisionNote: c.decisionNote,
      }));
      return NextResponse.json(
        { success: true, records, corrections, date },
        { headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } }
      );
    } else {
      const store = getMockStore();
      let records = store.attendances;
      if (!all && date && date !== "all") {
        records = records.filter((a) => a.date === date);
      }
      if (isEmployee) {
        records = records.filter((r) => r.employeeId === actor.employeeId);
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
    const actor = await resolveRequestActor(req);
    const role = actor?.role ?? null;

    const body = await req.json();
    const { action } = body;

    if (action !== "sync_biometric" && !actor) {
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

      const cloudSyncRes = await executeManualCloudSync({
        startDate,
        endDate,
        requestedBy: actor?.name || "Cloud Sync",
        bridgeTimeoutMs: 22000,
      });

      const rawRecords = await Attendance.find({}).sort({ date: -1, checkIn: 1 }).lean();
      const records = rawRecords.map(formatAttendanceRecord);

      return NextResponse.json({
        success: cloudSyncRes.reached,
        reached: cloudSyncRes.reached,
        records,
        syncedFrom: cloudSyncRes.syncedFrom,
        message: cloudSyncRes.reached
          ? `Cloud Sync Complete: Fetched ${cloudSyncRes.processed} punch(es) from eSSL K30 Pro (${cloudSyncRes.updatedRecords} attendance record(s) updated).`
          : cloudSyncRes.error || "Manual Cloud Sync queued.",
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
          requestedBy: actor?.name || "Admin",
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

      const actorName = actor?.name || role;
      const todayIst = getISTDateComponents(new Date()).dateStr;
      const conn = await connectToDatabase();

      if (conn) {
        const emp = await Employee.findOne({ employeeId }).lean();
        if (!emp) {
          return NextResponse.json({ error: `Employee ${employeeId} not found.` }, { status: 404 });
        }
        if (
          role === "manager" &&
          actor?.employeeId &&
          emp.reportingManagerId !== actor.employeeId &&
          emp.employeeId !== actor.employeeId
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
            ? minutesToExactHours(finalOutMins - finalInMins)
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
            userId: actor?.employeeId || actor?.userId || role,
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
          totalHours: inMins !== null && outMins !== null ? minutesToExactHours(outMins - inMins) : 0,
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

    if (action === "request_correction") {
      const targetEmpId = String(body.employeeId || actor?.employeeId || actor?.userId || "").trim();
      const targetDate = String(body.date || "").trim();
      const target: "checkIn" | "checkOut" | "both" =
        body.correctionTarget === "checkIn" || body.correctionTarget === "checkOut" || body.correctionTarget === "both"
          ? body.correctionTarget
          : "both";
      const reasonText = String(body.reason || "").trim();

      if (!targetEmpId || !/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
        return NextResponse.json({ error: "Valid employeeId and YYYY-MM-DD date are required." }, { status: 400 });
      }
      if (reasonText.length < 4) {
        return NextResponse.json({ error: "Reason for correction is required." }, { status: 400 });
      }

      const rawIn = target === "checkIn" || target === "both" ? body.requestedIn : undefined;
      const rawOut = target === "checkOut" || target === "both" ? body.requestedOut : undefined;
      const reqInMins = rawIn ? parseTimeToMinutes(String(rawIn)) : null;
      const reqOutMins = rawOut ? parseTimeToMinutes(String(rawOut)) : null;

      if ((target === "checkIn" || target === "both") && reqInMins === null) {
        return NextResponse.json({ error: "Valid Check-In correction time is required." }, { status: 400 });
      }
      if ((target === "checkOut" || target === "both") && reqOutMins === null) {
        return NextResponse.json({ error: "Valid Check-Out correction time is required." }, { status: 400 });
      }

      const conn = await connectToDatabase();
      if (!conn) {
        return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
      }

      const [emp, existing] = await Promise.all([
        Employee.findOne({ employeeId: targetEmpId }).lean(),
        Attendance.findOne({ employeeId: targetEmpId, date: targetDate }).lean(),
      ]);

      const origInMins = existing?.checkIn ? parseTimeToMinutes(existing.checkIn) : null;
      const origOutMins = existing?.checkOut ? parseTimeToMinutes(existing.checkOut) : null;
      const effectiveInMins = reqInMins !== null ? reqInMins : origInMins;
      const effectiveOutMins = reqOutMins !== null ? reqOutMins : origOutMins;

      if (effectiveInMins !== null && effectiveOutMins !== null && effectiveOutMins <= effectiveInMins) {
        return NextResponse.json(
          { error: "Check-Out time must be strictly after Check-In time." },
          { status: 400 }
        );
      }

      const formattedReqIn = reqInMins !== null ? formatMinsTo12h(reqInMins) : undefined;
      const formattedReqOut = reqOutMins !== null ? formatMinsTo12h(reqOutMins) : undefined;
      const nowStamp = new Date().toISOString().slice(0, 16).replace("T", " ");

      const doc = await AttendanceCorrectionModel.create({
        employeeId: targetEmpId,
        employeeName: emp?.name || actor?.name || targetEmpId,
        date: targetDate,
        correctionTarget: target,
        originalIn: body.originalIn || existing?.checkIn || undefined,
        originalOut: body.originalOut || existing?.checkOut || undefined,
        requestedIn: formattedReqIn,
        requestedOut: formattedReqOut,
        diffSummary: typeof body.diffSummary === "string" ? body.diffSummary.trim() : undefined,
        reason: reasonText,
        correctionType: body.correctionType,
        workMode: body.workMode || "Office",
        ticketRef: body.ticketRef,
        submittedBy: actor?.employeeId || actor?.userId || targetEmpId,
        submittedAt: nowStamp,
        status: "Awaiting Manager",
      });

      await AuditLog.create({
        auditId: `AUD-${Date.now()}`,
        user: actor?.name || emp?.name || "Employee",
        userId: actor?.employeeId || actor?.userId || targetEmpId,
        role: role || "employee",
        action: "Requested Attendance Correction",
        module: "Attendance",
        record: `${emp?.name || targetEmpId} (${targetDate}) · ${target}`,
        outcome: "Success",
        details: body.diffSummary || `${formattedReqIn || existing?.checkIn || "—"} → ${formattedReqOut || existing?.checkOut || "—"}`,
      }).catch(() => {});

      return NextResponse.json({
        success: true,
        correction: {
          id: doc._id.toString(),
          employeeId: doc.employeeId,
          date: doc.date,
          correctionTarget: doc.correctionTarget,
          originalIn: doc.originalIn,
          originalOut: doc.originalOut,
          requestedIn: doc.requestedIn,
          requestedOut: doc.requestedOut,
          diffSummary: doc.diffSummary,
          reason: doc.reason,
          correctionType: doc.correctionType,
          workMode: doc.workMode,
          ticketRef: doc.ticketRef,
          submittedBy: doc.submittedBy,
          submittedAt: doc.submittedAt,
          status: doc.status,
        },
      });
    }

    if (action === "decide_correction") {
      if (!role || !["manager", "hr_admin", "super_admin"].includes(role)) {
        return NextResponse.json(
          { error: "Forbidden. Only Manager, HR Admin, or Super Admin can review corrections." },
          { status: 403 }
        );
      }

      const corrId = String(body.correctionId || body.id || "").trim();
      const decision: "Approved" | "Rejected" | "Clarification" =
        body.decision === "Rejected" ? "Rejected" : body.decision === "Clarification" ? "Clarification" : "Approved";
      const note = String(body.note || body.decisionNote || "").trim();

      if (!corrId || !mongoose.Types.ObjectId.isValid(corrId)) {
        return NextResponse.json({ error: "Valid correction ID is required." }, { status: 400 });
      }

      const conn = await connectToDatabase();
      if (!conn) {
        return NextResponse.json({ error: "Database unavailable" }, { status: 503 });
      }

      const corrDoc = await AttendanceCorrectionModel.findById(corrId);
      if (!corrDoc) {
        return NextResponse.json({ error: "Correction request not found." }, { status: 404 });
      }

      corrDoc.status = decision;
      if (note) corrDoc.decisionNote = note;
      corrDoc.reviewedBy = actor?.name || role;
      corrDoc.reviewedAt = new Date();
      await corrDoc.save();

      if (decision === "Approved") {
        const [emp, existing] = await Promise.all([
          Employee.findOne({ employeeId: corrDoc.employeeId }).lean(),
          Attendance.findOne({ employeeId: corrDoc.employeeId, date: corrDoc.date }),
        ]);

        const origInMins = existing?.checkIn ? parseTimeToMinutes(existing.checkIn) : null;
        const origOutMins = existing?.checkOut ? parseTimeToMinutes(existing.checkOut) : null;
        const reqInMins =
          (corrDoc.correctionTarget === "checkIn" || corrDoc.correctionTarget === "both") && corrDoc.requestedIn
            ? parseTimeToMinutes(corrDoc.requestedIn)
            : null;
        const reqOutMins =
          (corrDoc.correctionTarget === "checkOut" || corrDoc.correctionTarget === "both") && corrDoc.requestedOut
            ? parseTimeToMinutes(corrDoc.requestedOut)
            : null;

        const finalInMins = reqInMins !== null ? reqInMins : origInMins;
        const finalOutMins = reqOutMins !== null ? reqOutMins : origOutMins;
        const finalCheckIn = finalInMins !== null ? formatMinsTo12h(finalInMins) : undefined;
        const finalCheckOut = finalOutMins !== null ? formatMinsTo12h(finalOutMins) : undefined;
        const totalHours =
          finalInMins !== null && finalOutMins !== null && finalOutMins > finalInMins
            ? minutesToExactHours(finalOutMins - finalInMins)
            : existing?.totalHours || 0;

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
          const todayIst = getISTDateComponents(new Date()).dateStr;
          exception = corrDoc.date < todayIst ? "Missed Check-Out" : "";
        }

        await Attendance.findOneAndUpdate(
          { employeeId: corrDoc.employeeId, date: corrDoc.date },
          {
            $set: {
              employeeId: corrDoc.employeeId,
              employeeName: emp?.name || corrDoc.employeeName || "Employee",
              department: emp?.department || "Operations",
              branch: emp?.branch || "Headquarters",
              date: corrDoc.date,
              checkIn: finalCheckIn,
              checkOut: finalCheckOut,
              totalHours,
              status: computedStatus,
              exception: exception || undefined,
              source: existing?.source || "Biometric",
              confirmation: "Confirmed",
              deviceUsed: existing?.deviceUsed || `Correction Approved (${actor?.name || role})`,
            },
          },
          { upsert: true, new: true }
        );
      }

      const rawRecords = await Attendance.find({}).sort({ date: -1, checkIn: 1 }).lean();
      return NextResponse.json({
        success: true,
        correction: {
          id: corrDoc._id.toString(),
          status: corrDoc.status,
          decisionNote: corrDoc.decisionNote,
        },
        records: rawRecords.map(formatAttendanceRecord),
      });
    }

    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const actor = await resolveRequestActor(req);
    if (!actor) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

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
          record.correction.reviewedBy = actor.name;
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
