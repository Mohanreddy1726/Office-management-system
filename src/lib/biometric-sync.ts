import { Attendance } from "@/models/Attendance";
import { BiometricMapping, BiometricDevice, UnmappedPunch } from "@/models/Biometric";
import { Employee } from "@/models/Employee";
import { SyncJob } from "@/models/SyncJob";
import ZKLib from "node-zklib";
import net from "net";
import { classifyLoginTime, parseTimeToMinutes } from "@/lib/policies";

export function getISTDateComponents(date: Date) {
  const dateStr = date.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }); // YYYY-MM-DD
  const timeStr = date.toLocaleTimeString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
  const hour24Raw = Number(
    date.toLocaleTimeString("en-US", {
      timeZone: "Asia/Kolkata",
      hour: "numeric",
      hourCycle: "h23",
    })
  );
  const hour24 = hour24Raw === 24 ? 0 : hour24Raw;
  const minute = Number(date.toLocaleTimeString("en-US", { timeZone: "Asia/Kolkata", minute: "numeric" }));
  return { dateStr, timeStr, hour24, minute };
}

/**
 * Summarizes an array of punch timestamps for a single IST day.
 * If only one punch exists:
 * - At/after 14:00 IST -> treated as evening Check-Out with missed Check-In (`Half-day`, `exception: "Missed Check-In"`).
 * - Before 14:00 IST -> treated as Check-In; past days without Check-Out are flagged `Missed Check-Out`.
 */
export function summarizeDayPunches(
  rawPunches: Date[],
  dateStr: string,
  todayDateStr: string = getISTDateComponents(new Date()).dateStr
): {
  checkIn: string | null;
  checkOut: string | null;
  totalHours: number;
  status: "Present" | "Late" | "Half-day";
  exception: string;
} {
  const punches = [...rawPunches].sort((a, b) => a.getTime() - b.getTime());
  const first = punches[0];
  const last = punches[punches.length - 1];
  const firstComp = getISTDateComponents(first);

  if (punches.length > 1 && last.getTime() - first.getTime() >= 2 * 60 * 1000) {
    const checkIn = firstComp.timeStr;
    const checkOut = getISTDateComponents(last).timeStr;
    const totalHours = Math.round(((last.getTime() - first.getTime()) / (1000 * 60 * 60)) * 10) / 10;
    const loginClass = classifyLoginTime(checkIn);
    let status: "Present" | "Late" | "Half-day" =
      loginClass.status === "Half Day" ? "Half-day" : loginClass.status;
    if (totalHours > 0 && totalHours < 4.5) {
      status = "Half-day";
    }
    return { checkIn, checkOut, totalHours, status, exception: "" };
  }

  const singleMins = firstComp.hour24 * 60 + firstComp.minute;
  if (singleMins >= 14 * 60) {
    return {
      checkIn: null,
      checkOut: firstComp.timeStr,
      totalHours: 0,
      status: "Half-day",
      exception: "Missed Check-In",
    };
  }

  const loginClass = classifyLoginTime(firstComp.timeStr);
  const status: "Present" | "Late" | "Half-day" =
    loginClass.status === "Half Day" ? "Half-day" : loginClass.status;
  return {
    checkIn: firstComp.timeStr,
    checkOut: null,
    totalHours: 0,
    status,
    exception: dateStr < todayDateStr ? "Missed Check-Out" : "",
  };
}

function checkTcpPort(host: string, port: number, timeoutMs = 1500): Promise<boolean> {
  return new Promise((resolve) => {
    const sock = net.createConnection({ host, port, timeout: timeoutMs }, () => {
      sock.destroy();
      resolve(true);
    });
    sock.on("error", () => {
      sock.destroy();
      resolve(false);
    });
    sock.on("timeout", () => {
      sock.destroy();
      resolve(false);
    });
  });
}

/**
 * Reconciles all punch logs (from live machine and stored unmapped punches)
 * for a specific mapped biometric ID into the employee's Attendance records.
 */
export async function reconcileEmployeePunches(
  biometricId: string,
  employee: { employeeId: string; name: string; department?: string; branch?: string }
): Promise<number> {
  const cleanBioId = String(biometricId).trim();
  if (!cleanBioId) return 0;

  const punchesList: Date[] = [];

  // 1. Try to connect to live physical terminal only if reachable on LAN
  try {
    const dev = await BiometricDevice.findOne({ deviceId: "DEV-01" });
    const targetIp = dev?.ipAddress || "192.168.29.201";
    const targetPort = dev?.port || 4370;
    const reachable = await checkTcpPort(targetIp, targetPort, 1200);
    if (reachable) {
      const zk = new ZKLib(targetIp, targetPort, 4000, 2000, 0, "tcp");
      await zk.createSocket();
      const logsRes = await zk.getAttendances();
      await zk.disconnect();

      if (Array.isArray(logsRes?.data)) {
        for (const log of logsRes.data) {
          if (String(log.deviceUserId).trim() === cleanBioId && log.recordTime) {
            const d = new Date(log.recordTime);
            if (!isNaN(d.getTime()) && d.getFullYear() >= 2020) {
              punchesList.push(d);
            }
          }
        }
      }
    }
  } catch {
    // Machine unreachable from current host (e.g. cloud deployment), fallback to DB
  }

  // 2. Also retrieve unresolved stored punches from MongoDB Atlas
  const dbPunches = await UnmappedPunch.find({ biometricId: cleanBioId }).select("punchTime").lean();
  for (const p of dbPunches) {
    if (p.punchTime) {
      const d = new Date(p.punchTime);
      if (!isNaN(d.getTime()) && d.getFullYear() >= 2020) {
        punchesList.push(d);
      }
    }
  }

  if (punchesList.length === 0) return 0;

  // Group punches by IST date YYYY-MM-DD
  const dayGroups = new Map<string, Date[]>();
  for (const d of punchesList) {
    const { dateStr } = getISTDateComponents(d);
    if (!dayGroups.has(dateStr)) dayGroups.set(dateStr, []);
    dayGroups.get(dateStr)!.push(d);
  }

  const todayIst = getISTDateComponents(new Date()).dateStr;
  const bulkOps: any[] = [];
  for (const [dateStr, punches] of dayGroups.entries()) {
    const summary = summarizeDayPunches(punches, dateStr, todayIst);

    bulkOps.push({
      updateOne: {
        filter: { employeeId: employee.employeeId, date: dateStr },
        update: {
          $set: {
            employeeId: employee.employeeId,
            employeeName: employee.name,
            department: employee.department || "Operations",
            branch: employee.branch || "Headquarters",
            date: dateStr,
            checkIn: summary.checkIn,
            checkOut: summary.checkOut,
            totalHours: summary.totalHours,
            status: summary.status,
            exception: summary.exception || undefined,
            source: "Biometric",
            confirmation: "Confirmed",
            deviceUsed: "eSSL K30 Pro - Main Office",
            updatedAt: new Date(),
          },
          $setOnInsert: { createdAt: new Date() },
        },
        upsert: true,
      },
    });
  }

  if (bulkOps.length > 0) {
    await Attendance.bulkWrite(bulkOps, { ordered: false });
  }

  // Mark all unmapped punches for this biometric ID as resolved
  await UnmappedPunch.updateMany(
    { biometricId: cleanBioId },
    { $set: { resolved: true, updatedAt: new Date() } }
  );

  return bulkOps.length;
}

/**
 * Self-healing reconcile: Scans all active biometric mappings and reconciles
 * any unresolved punches in MongoDB Atlas into official Attendance records.
 */
export async function reconcileAllActiveMappings(): Promise<{ processedPunches: number; updatedRecords: number }> {
  const activeMappings = await BiometricMapping.find({ status: "Active" }).lean();
  if (activeMappings.length === 0) return { processedPunches: 0, updatedRecords: 0 };

  const activePins = activeMappings.map((m) => String(m.biometricId).trim());
  const pendingPunches = await UnmappedPunch.find({
    biometricId: { $in: activePins },
    resolved: false,
  })
    .select("biometricId punchTime")
    .lean();

  if (pendingPunches.length === 0) return { processedPunches: 0, updatedRecords: 0 };

  const pinToMapping = new Map(activeMappings.map((m) => [String(m.biometricId).trim(), m]));
  const employees = await Employee.find({}, "employeeId name department branch").lean();
  const empMap = new Map(employees.map((e) => [e.employeeId, e]));

  const dayGroups = new Map<string, { employeeId: string; date: string; punches: Date[] }>();
  for (const p of pendingPunches) {
    if (!p.punchTime) continue;
    const d = new Date(p.punchTime);
    if (isNaN(d.getTime())) continue;

    const mapping = pinToMapping.get(String(p.biometricId).trim());
    if (!mapping) continue;

    const { dateStr } = getISTDateComponents(d);
    const key = `${mapping.employeeId}_${dateStr}`;
    if (!dayGroups.has(key)) {
      dayGroups.set(key, { employeeId: mapping.employeeId, date: dateStr, punches: [] });
    }
    dayGroups.get(key)!.punches.push(d);
  }

  const todayIst = getISTDateComponents(new Date()).dateStr;
  const bulkOps: any[] = [];
  for (const item of dayGroups.values()) {
    const summary = summarizeDayPunches(item.punches, item.date, todayIst);
    const emp = empMap.get(item.employeeId);

    bulkOps.push({
      updateOne: {
        filter: { employeeId: item.employeeId, date: item.date },
        update: {
          $set: {
            employeeId: item.employeeId,
            employeeName: emp?.name || "Employee",
            department: emp?.department || "Operations",
            branch: emp?.branch || "Headquarters",
            date: item.date,
            checkIn: summary.checkIn,
            checkOut: summary.checkOut,
            totalHours: summary.totalHours,
            status: summary.status,
            exception: summary.exception || undefined,
            source: "Biometric",
            confirmation: "Confirmed",
            deviceUsed: "eSSL K30 Pro - Main Office",
            updatedAt: new Date(),
          },
          $setOnInsert: { createdAt: new Date() },
        },
        upsert: true,
      },
    });
  }

  if (bulkOps.length > 0) {
    await Attendance.bulkWrite(bulkOps, { ordered: false });
    await UnmappedPunch.updateMany(
      { biometricId: { $in: activePins } },
      { $set: { resolved: true, updatedAt: new Date() } }
    );
  }

  return { processedPunches: pendingPunches.length, updatedRecords: bulkOps.length };
}

/**
 * Connects to physical hardware, downloads raw logs, updates mapped attendance records,
 * saves unmapped logs, and updates terminal health status.
 */
export async function syncLiveBiometricHardware(
  overrideIp?: string,
  overridePort?: number,
  options?: { recentOnlyDays?: number; connectTimeoutMs?: number }
): Promise<{
  success: boolean;
  totalLogs: number;
  recentLogsChecked?: number;
  skippedOldLogs?: number;
  updatedRecords: number;
  userCount?: number;
  error?: string;
}> {
  let targetIp = overrideIp || "192.168.29.201";
  let targetPort = overridePort || 4370;
  let commKey = 0;

  const dev =
    (await BiometricDevice.findOne({ deviceId: "DEV-01" })) ||
    (await BiometricDevice.findOne({ connection: "TCP/IP" }));
  if (dev?.ipAddress && !overrideIp) targetIp = dev.ipAddress;
  if (dev?.port && !overridePort) targetPort = dev.port;
  if (dev?.commKey) commKey = Number(dev.commKey) || 0;

  const reachable = await checkTcpPort(targetIp, targetPort, options?.connectTimeoutMs ?? 2000);
  if (!reachable) {
    return {
      success: false,
      totalLogs: 0,
      updatedRecords: 0,
      error: `Biometric terminal at ${targetIp}:${targetPort} is not reachable from this host.`,
    };
  }

  try {
    const zk = new ZKLib(targetIp, targetPort, 15000, 4000, commKey, "tcp");
    await zk.createSocket();
    const usersRes = await zk.getUsers().catch(() => null);
    const logsRes = await zk.getAttendances();
    await zk.disconnect();

    const punches = logsRes?.data || [];
    const enrolledUsersCount = usersRes?.data?.length || dev?.enrolledUsersCount || 25;
    const mappings = await BiometricMapping.find({ status: "Active" });
    const pinToMapping = new Map(mappings.map((m) => [String(m.biometricId).trim(), m]));
    const employees = await Employee.find({});
    const empMap = new Map(employees.map((e) => [e.employeeId, e]));

    // Determine incremental watermark per mapped employee (keep 1-day overlap to catch evening check-outs)
    const empMaxDates: Array<{ _id: string; maxDate: string }> = await Attendance.aggregate([
      { $group: { _id: "$employeeId", maxDate: { $max: "$date" } } },
    ]);
    const empCutoffMap = new Map<string, string>();
    for (const row of empMaxDates) {
      if (row._id && row.maxDate) {
        const d = new Date(row.maxDate + "T00:00:00Z");
        d.setUTCDate(d.getUTCDate() - 1);
        empCutoffMap.set(row._id, d.toISOString().slice(0, 10));
      }
    }

    // Determine incremental watermark for unmapped punches (only store new/recent unmapped punches)
    const latestUnmapped = await UnmappedPunch.findOne({})
      .sort({ punchTime: -1 })
      .select("punchTime")
      .lean();
    let unmappedCutoffIso: string | null = null;
    if (latestUnmapped?.punchTime) {
      const latestDateStr = getISTDateComponents(new Date(latestUnmapped.punchTime)).dateStr;
      const d = new Date(latestDateStr + "T00:00:00Z");
      d.setUTCDate(d.getUTCDate() - 1);
      unmappedCutoffIso = d.toISOString().slice(0, 10);
    }

    const explicitCutoffIso = options?.recentOnlyDays
      ? getISTDateComponents(new Date(Date.now() - options.recentOnlyDays * 86400000)).dateStr
      : null;

    const groups = new Map<string, { employeeId: string; date: string; punches: Date[] }>();
    const unmappedGroups = new Map<string, { biometricId: string; date: string; punches: Date[] }>();
    let recentLogsChecked = 0;
    let skippedOldLogs = 0;

    for (const log of punches) {
      if (!log.deviceUserId || !log.recordTime) continue;
      const pin = String(log.deviceUserId).trim();
      if (!pin) continue;

      const d = new Date(log.recordTime);
      if (isNaN(d.getTime()) || d.getFullYear() < 2020) continue;

      const { dateStr } = getISTDateComponents(d);
      if (explicitCutoffIso && dateStr < explicitCutoffIso) {
        skippedOldLogs++;
        continue;
      }

      const mapping = pinToMapping.get(pin);

      if (mapping) {
        const empCutoff = empCutoffMap.get(mapping.employeeId);
        if (empCutoff && dateStr < empCutoff) {
          skippedOldLogs++;
          continue;
        }
        recentLogsChecked++;
        const key = `${mapping.employeeId}_${dateStr}`;
        if (!groups.has(key)) {
          groups.set(key, { employeeId: mapping.employeeId, date: dateStr, punches: [] });
        }
        groups.get(key)!.punches.push(d);
      } else {
        if (unmappedCutoffIso && dateStr < unmappedCutoffIso) {
          skippedOldLogs++;
          continue;
        }
        recentLogsChecked++;
        const unKey = `${pin}_${dateStr}`;
        if (!unmappedGroups.has(unKey)) {
          unmappedGroups.set(unKey, { biometricId: pin, date: dateStr, punches: [] });
        }
        unmappedGroups.get(unKey)!.punches.push(d);
      }
    }

    // Fetch existing attendance docs for candidate dates so we only write records that are new or actually changed
    const candidateDates = Array.from(new Set(Array.from(groups.values()).map((g) => g.date)));
    const existingAttDocs =
      candidateDates.length > 0
        ? await Attendance.find({ date: { $in: candidateDates } }).lean()
        : [];
    const existingAttMap = new Map(
      existingAttDocs.map((doc: any) => [`${doc.employeeId}_${doc.date}`, doc])
    );

    const todayIst = getISTDateComponents(new Date()).dateStr;
    const bulkOps: any[] = [];
    for (const item of groups.values()) {
      const summary = summarizeDayPunches(item.punches, item.date, todayIst);
      const existing = existingAttMap.get(`${item.employeeId}_${item.date}`);

      // Preserve manual overrides entered by HR/Manager/Super Admin
      let finalCheckIn = summary.checkIn;
      let finalCheckOut = summary.checkOut;
      let finalHours = summary.totalHours;
      let finalStatus = summary.status;
      let finalException = summary.exception;
      let finalSource: "Biometric" | "Manual" = "Biometric";
      let finalDevice = dev?.name || "eSSL K30 Pro - Main Office";

      if (existing?.source === "Manual") {
        if (existing.checkIn && existing.checkOut) {
          continue;
        }
        finalCheckIn = existing.checkIn || summary.checkIn || null;
        finalCheckOut = summary.checkOut || existing.checkOut || null;
        finalSource = "Manual";
        finalDevice = existing.deviceUsed || finalDevice;
        if (finalCheckIn && finalCheckOut) {
          const inComp = classifyLoginTime(finalCheckIn);
          finalStatus = inComp.status === "Half Day" ? "Half-day" : inComp.status;
          finalException = "";
          // Preserve existing hours if biometric only has one punch, or compute if two biometric punches exist
          finalHours = summary.totalHours > 0 ? summary.totalHours : Number(existing.totalHours || 0);
        } else if (finalCheckOut && !finalCheckIn) {
          finalStatus = "Half-day";
          finalException = "Missed Check-In";
        } else if (finalCheckIn && !finalCheckOut) {
          const inComp = classifyLoginTime(finalCheckIn);
          finalStatus = inComp.status === "Half Day" ? "Half-day" : inComp.status;
          finalException = item.date < todayIst ? "Missed Check-Out" : "";
        }
      }

      if (
        existing &&
        (existing.checkIn || null) === (finalCheckIn || null) &&
        (existing.checkOut || null) === (finalCheckOut || null) &&
        existing.status === finalStatus &&
        (existing.exception || "") === (finalException || "") &&
        (existing.source || "Biometric") === finalSource &&
        Number(existing.totalHours || 0) === finalHours
      ) {
        continue;
      }

      const emp = empMap.get(item.employeeId);

      bulkOps.push({
        updateOne: {
          filter: { employeeId: item.employeeId, date: item.date },
          update: {
            $set: {
              employeeId: item.employeeId,
              employeeName: emp?.name || "Employee",
              department: emp?.department || "Operations",
              branch: emp?.branch || "Headquarters",
              date: item.date,
              checkIn: finalCheckIn,
              checkOut: finalCheckOut,
              totalHours: finalHours,
              status: finalStatus,
              exception: finalException || undefined,
              source: finalSource,
              confirmation: "Confirmed",
              deviceUsed: finalDevice,
              updatedAt: new Date(),
            },
            $setOnInsert: { createdAt: new Date() },
          },
          upsert: true,
        },
      });
    }

    if (bulkOps.length > 0) {
      await Attendance.bulkWrite(bulkOps, { ordered: false });
    }

    // Save only recent/new unmapped punches in batches of 500
    const unmappedBulk: any[] = [];
    for (const item of unmappedGroups.values()) {
      item.punches.sort((a, b) => a.getTime() - b.getTime());
      const first = item.punches[0];
      const last = item.punches[item.punches.length - 1];

      unmappedBulk.push({
        updateOne: {
          filter: { deviceId: dev?.deviceId || "DEV-01", biometricId: item.biometricId, punchTime: first },
          update: {
            $set: {
              deviceId: dev?.deviceId || "DEV-01",
              biometricId: item.biometricId,
              punchTime: first,
              punchType: item.punches.length > 1 ? "CheckIn" : "Unknown",
              resolved: false,
              updatedAt: new Date(),
            },
            $setOnInsert: { createdAt: new Date() },
          },
          upsert: true,
        },
      });

      if (item.punches.length > 1) {
        unmappedBulk.push({
          updateOne: {
            filter: { deviceId: dev?.deviceId || "DEV-01", biometricId: item.biometricId, punchTime: last },
            update: {
              $set: {
                deviceId: dev?.deviceId || "DEV-01",
                biometricId: item.biometricId,
                punchTime: last,
                punchType: "CheckOut",
                resolved: false,
                updatedAt: new Date(),
              },
              $setOnInsert: { createdAt: new Date() },
            },
            upsert: true,
          },
        });
      }
    }

    if (unmappedBulk.length > 0) {
      for (let i = 0; i < unmappedBulk.length; i += 500) {
        const chunk = unmappedBulk.slice(i, i + 500);
        await UnmappedPunch.bulkWrite(chunk, { ordered: false }).catch(() => {});
      }
    }

    // Mark mapped pins resolved only if any unresolved remain
    const mappedPins = Array.from(pinToMapping.keys());
    if (mappedPins.length > 0) {
      await UnmappedPunch.updateMany(
        { biometricId: { $in: mappedPins }, resolved: false },
        { $set: { resolved: true, updatedAt: new Date() } }
      );
    }

    await BiometricDevice.updateOne(
      { deviceId: dev?.deviceId || "DEV-01" },
      {
        $set: {
          status: "Online",
          lastSync: new Date(),
          totalLogsCount: punches.length,
          enrolledUsersCount,
        },
      }
    );

    return {
      success: true,
      totalLogs: punches.length,
      recentLogsChecked,
      skippedOldLogs,
      updatedRecords: bulkOps.length,
      userCount: enrolledUsersCount,
    };
  } catch (err: any) {
    return { success: false, totalLogs: 0, updatedRecords: 0, error: err.message };
  }
}

/**
 * When the Next.js server runs on a cloud host (e.g. Vercel) that cannot directly
 * reach the office LAN IP (192.168.29.201), dispatch a manual on-demand SyncJob to
 * the Office Biometric Bridge (listening via MongoDB Change Streams) and await up
 * to `timeoutMs` for completion. Zero background auto-sync or idle CPU.
 */
export async function dispatchBiometricSyncThroughBridge(options?: {
  action?: "sync_biometric" | "sync_device" | "test_connection";
  deviceId?: string;
  ipAddress?: string;
  port?: number;
  requestedBy?: string;
  timeoutMs?: number;
}): Promise<{
  reached: boolean;
  summary?: {
    totalLogs?: number;
    recentLogsChecked?: number;
    skippedOldLogs?: number;
    updatedRecords?: number;
    userCount?: number;
  };
  error?: string;
}> {
  const timeoutMs = options?.timeoutMs ?? 12000;
  const jobId = `SYNC-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  try {
    const job = await SyncJob.create({
      jobId,
      action: options?.action || "sync_biometric",
      deviceId: options?.deviceId || "DEV-01",
      ipAddress: options?.ipAddress,
      port: options?.port,
      requestedBy: options?.requestedBy || "Admin",
      status: "pending",
    });

    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 450));
      const latest = await SyncJob.findById(job._id).lean();
      if (!latest) break;
      if (latest.status === "completed") {
        return { reached: true, summary: latest.summary };
      }
      if (latest.status === "failed") {
        return { reached: false, error: latest.error || "Biometric terminal connection failed via office bridge." };
      }
    }

    await SyncJob.updateOne(
      { _id: job._id, status: { $in: ["pending", "running"] } },
      { $set: { status: "failed", error: "Office Biometric Bridge did not respond in time.", completedAt: new Date() } }
    ).catch(() => {});

    return {
      reached: false,
      error: "Office Biometric Bridge is offline or office PC is asleep. Ensure RenDesk Biometric Bridge is running on an office LAN PC.",
    };
  } catch (err: any) {
    return { reached: false, error: err?.message || "Failed to dispatch biometric bridge sync" };
  }
}

function istDateTimeFromTimeLabel(dateStr: string, timeStr?: string | null): Date | null {
  if (!timeStr) return null;
  const mins = parseTimeToMinutes(timeStr);
  if (mins === null) return null;
  const hh = String(Math.floor(mins / 60) % 24).padStart(2, "0");
  const mm = String(mins % 60).padStart(2, "0");
  const d = new Date(`${dateStr}T${hh}:${mm}:00+05:30`);
  return isNaN(d.getTime()) ? null : d;
}

/**
 * Resolves the target BiometricDevice document for an incoming ADMS serial number
 * and records its live online heartbeat (rate-limited DB writes for low idle CPU).
 */
export async function touchAdmsDeviceHeartbeat(
  serialNumber?: string | null,
  attStamp?: string | null,
  _debugNote?: string | null,
  extraSet?: Record<string, any>
) {
  const sn = serialNumber?.trim() || "";
  let dev = sn
    ? await BiometricDevice.findOne({ serialNumber: sn }).select("_id deviceId name admsAttStamp lastSync").lean()
    : null;
  if (!dev) {
    dev =
      (await BiometricDevice.findOne({ deviceId: "DEV-01" }).select("_id deviceId name admsAttStamp lastSync").lean()) ||
      (await BiometricDevice.findOne({}).select("_id deviceId name admsAttStamp lastSync").lean());
  }

  const isValidAttStamp =
    attStamp &&
    attStamp !== "0" &&
    attStamp !== "None" &&
    attStamp !== "9999" &&
    /^\d{8,}$/.test(attStamp);

  if (dev) {
    const staleSync = !dev.lastSync || Date.now() - new Date(dev.lastSync).getTime() > 120_000;
    const needsWrite = Boolean(isValidAttStamp || extraSet || staleSync || sn);
    if (needsWrite) {
      const updateFields: Record<string, any> = {
        status: "Online",
        lastSync: new Date(),
        ...(extraSet || {}),
      };
      if (sn) updateFields.serialNumber = sn;
      if (isValidAttStamp) updateFields.admsAttStamp = attStamp;
      await BiometricDevice.updateOne({ _id: dev._id }, { $set: updateFields });
    }
    const storedStamp = isValidAttStamp ? attStamp : dev.admsAttStamp;
    const safeStamp =
      storedStamp && storedStamp !== "9999" && /^\d{8,}$/.test(storedStamp)
        ? storedStamp
        : "0";
    return { deviceId: dev.deviceId, name: dev.name, admsAttStamp: safeStamp };
  }

  return { deviceId: "DEV-01", name: "eSSL K30 Pro - Main Office", admsAttStamp: "0" };
}

/**
 * Lightweight heartbeat + atomic command pop: avoids DB writes on idle polls
 * unless a command is queued or lastSync is > 2 minutes old.
 */
export async function popPendingAdmsCommand(
  serialNumber?: string | null,
  _debugNote?: string | null
): Promise<string | null> {
  const sn = serialNumber?.trim() || "";
  const filter = sn ? { $or: [{ serialNumber: sn }, { deviceId: "DEV-01" }] } : { deviceId: "DEV-01" };
  const existing = await BiometricDevice.findOne(filter)
    .select("_id pendingAdmsCommand lastSync serialNumber")
    .sort({ serialNumber: -1 })
    .lean();

  if (!existing) return null;

  if (existing.pendingAdmsCommand) {
    const popped = await BiometricDevice.findOneAndUpdate(
      { _id: existing._id },
      {
        $set: {
          status: "Online",
          lastSync: new Date(),
          ...(sn ? { serialNumber: sn } : {}),
        },
        $unset: { pendingAdmsCommand: "" },
      }
    ).lean();
    return popped?.pendingAdmsCommand || null;
  }

  // Only refresh lastSync at most once every 2 minutes during idle polls
  const lastSyncMs = existing.lastSync ? new Date(existing.lastSync).getTime() : 0;
  if (!lastSyncMs || Date.now() - lastSyncMs > 120_000 || (sn && existing.serialNumber !== sn)) {
    await BiometricDevice.updateOne(
      { _id: existing._id },
      { $set: { status: "Online", lastSync: new Date(), ...(sn ? { serialNumber: sn } : {}) } }
    );
  }

  return null;
}

/**
 * Marks a queued ADMS command ID as completed when the device posts to /iclock/devicecmd.
 */
export async function recordAdmsCommandCompletion(serialNumber?: string | null, cmdId?: string | null) {
  const extra: Record<string, any> = {};
  if (cmdId) extra.completedAdmsCommandId = cmdId;
  await touchAdmsDeviceHeartbeat(serialNumber, null, null, Object.keys(extra).length ? extra : undefined);
}

/**
 * Parses eSSL / ZKTeco ADMS `ATTLOG` tab-separated lines:
 * `PIN\tYYYY-MM-DD HH:MM:SS\tStatus\tVerify\tWorkCode...`
 */
export function parseAdmsAttLogPayload(rawBody: string): Array<{ biometricId: string; punchTime: Date }> {
  const results: Array<{ biometricId: string; punchTime: Date }> = [];
  if (!rawBody) return results;

  const lines = rawBody.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    // Standard ADMS separates fields by tab; tolerate multi-space separation too
    const parts = line.includes("\t") ? line.split("\t") : line.split(/\s{2,}/);
    let pin = (parts[0] || "").trim();
    let tsRaw = (parts[1] || "").trim();

    // Fallback if separated by single space: PIN YYYY-MM-DD HH:MM:SS ...
    if (!tsRaw) {
      const m = /^(\S+)\s+(\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}:\d{2})/.exec(line);
      if (m) {
        pin = m[1].trim();
        tsRaw = m[2].trim();
      }
    }

    if (!pin || !tsRaw) continue;
    const normalizedIso = `${tsRaw.replace(" ", "T")}+05:30`;
    const punchTime = new Date(normalizedIso);
    if (isNaN(punchTime.getTime()) || punchTime.getFullYear() < 2020) continue;

    results.push({ biometricId: pin, punchTime });
  }

  return results;
}

/**
 * Ingests real-time or batched punches pushed via eSSL ADMS (`POST /iclock/cdata`).
 */
export async function ingestAdmsAttendancePunches(input: {
  serialNumber?: string | null;
  attStamp?: string | null;
  punches: Array<{ biometricId: string; punchTime: Date }>;
}): Promise<{ processed: number; updatedRecords: number; unmappedSaved: number }> {
  const punches = input.punches || [];
  const devMeta = await touchAdmsDeviceHeartbeat(input.serialNumber, input.attStamp, null, {
    admsLastBatchCount: punches.length,
    admsLastIngestAt: new Date(),
  });
  if (punches.length === 0) {
    return { processed: 0, updatedRecords: 0, unmappedSaved: 0 };
  }

  const mappings = await BiometricMapping.find({ status: "Active" }).lean();
  const pinToMapping = new Map(mappings.map((m) => [String(m.biometricId).trim(), m]));
  const employees = await Employee.find({}, "employeeId name department branch").lean();
  const empMap = new Map(employees.map((e) => [e.employeeId, e]));

  const recentCutoffIso = getISTDateComponents(new Date(Date.now() - 35 * 86400000)).dateStr;

  const unmappedBulk: any[] = [];
  const touchedGroups = new Map<string, { employeeId: string; biometricId: string; dateStr: string; punches: Date[] }>();
  let unmappedSaved = 0;

  for (const p of punches) {
    const pin = String(p.biometricId).trim();
    const { dateStr } = getISTDateComponents(p.punchTime);
    const mapping = pinToMapping.get(pin);

    if (mapping) {
      unmappedBulk.push({
        updateOne: {
          filter: { biometricId: pin, punchTime: p.punchTime },
          update: {
            $set: {
              deviceId: devMeta.deviceId,
              biometricId: pin,
              punchTime: p.punchTime,
              punchType: "Unknown",
              resolved: true,
              updatedAt: new Date(),
            },
            $setOnInsert: { createdAt: new Date() },
          },
          upsert: true,
        },
      });

      const key = `${mapping.employeeId}_${dateStr}`;
      if (!touchedGroups.has(key)) {
        touchedGroups.set(key, {
          employeeId: mapping.employeeId,
          biometricId: pin,
          dateStr,
          punches: [],
        });
      }
      touchedGroups.get(key)!.punches.push(p.punchTime);
    } else if (dateStr >= recentCutoffIso) {
      unmappedSaved++;
      unmappedBulk.push({
        updateOne: {
          filter: { biometricId: pin, punchTime: p.punchTime },
          update: {
            $set: {
              deviceId: devMeta.deviceId,
              biometricId: pin,
              punchTime: p.punchTime,
              punchType: "Unknown",
              resolved: false,
              updatedAt: new Date(),
            },
            $setOnInsert: { createdAt: new Date() },
          },
          upsert: true,
        },
      });
    }
  }

  if (unmappedBulk.length > 0) {
    for (let i = 0; i < unmappedBulk.length; i += 500) {
      await UnmappedPunch.bulkWrite(unmappedBulk.slice(i, i + 500), { ordered: false }).catch(() => {});
    }
  }

  if (touchedGroups.size === 0) {
    return { processed: punches.length, updatedRecords: 0, unmappedSaved };
  }

  const candidateEmpIds = Array.from(new Set(Array.from(touchedGroups.values()).map((g) => g.employeeId)));
  const candidateDates = Array.from(new Set(Array.from(touchedGroups.values()).map((g) => g.dateStr)));
  const candidatePins = Array.from(new Set(Array.from(touchedGroups.values()).map((g) => g.biometricId)));

  const sortedDates = [...candidateDates].sort();
  const minDayStart = new Date(`${sortedDates[0]}T00:00:00+05:30`);
  const maxDayEnd = new Date(`${sortedDates[sortedDates.length - 1]}T23:59:59.999+05:30`);

  const [existingAttDocs, storedDayPunches] = await Promise.all([
    Attendance.find({ employeeId: { $in: candidateEmpIds }, date: { $in: candidateDates } }).lean(),
    UnmappedPunch.find({
      biometricId: { $in: candidatePins },
      punchTime: { $gte: minDayStart, $lte: maxDayEnd },
    })
      .select("biometricId punchTime")
      .lean(),
  ]);

  const existingAttMap = new Map(
    existingAttDocs.map((doc: any) => [`${doc.employeeId}_${doc.date}`, doc])
  );

  const storedPunchMap = new Map<string, Date[]>();
  for (const sp of storedDayPunches) {
    if (!sp.punchTime) continue;
    const d = new Date(sp.punchTime);
    if (isNaN(d.getTime())) continue;
    const { dateStr } = getISTDateComponents(d);
    const k = `${String(sp.biometricId).trim()}_${dateStr}`;
    if (!storedPunchMap.has(k)) storedPunchMap.set(k, []);
    storedPunchMap.get(k)!.push(d);
  }

  const todayIst = getISTDateComponents(new Date()).dateStr;
  const attBulkOps: any[] = [];

  for (const group of touchedGroups.values()) {
    const existing = existingAttMap.get(`${group.employeeId}_${group.dateStr}`);
    if (existing?.confirmation === "Locked" || existing?.status === "On Leave") {
      continue;
    }
    if (existing?.source === "Manual" && existing.checkIn && existing.checkOut) {
      continue;
    }

    const mergedMap = new Map<number, Date>();
    for (const d of group.punches) {
      mergedMap.set(d.getTime(), d);
    }
    for (const d of storedPunchMap.get(`${group.biometricId}_${group.dateStr}`) || []) {
      mergedMap.set(d.getTime(), d);
    }

    const combinedPunches = Array.from(mergedMap.values()).sort((a, b) => a.getTime() - b.getTime());
    const summary = summarizeDayPunches(combinedPunches, group.dateStr, todayIst);

    let finalCheckIn = summary.checkIn;
    let finalCheckOut = summary.checkOut;
    let finalHours = summary.totalHours;
    let finalStatus = summary.status;
    let finalException = summary.exception;
    let finalSource: "Biometric" | "Manual" = "Biometric";
    let finalDevice = devMeta.name || "eSSL K30 Pro - Main Office";

    if (existing) {
      // Preserve single existing checkIn/checkOut if not already represented by a nearby raw punch
      const hasNearbyPunch = (dt: Date) =>
        Array.from(mergedMap.keys()).some((ts) => Math.abs(ts - dt.getTime()) < 90_000);

      const existingInDt = istDateTimeFromTimeLabel(group.dateStr, existing.checkIn);
      const existingOutDt = istDateTimeFromTimeLabel(group.dateStr, existing.checkOut);
      const withExisting = new Map<number, Date>(mergedMap);
      let addedExisting = false;
      if (existingInDt && !hasNearbyPunch(existingInDt)) {
        withExisting.set(existingInDt.getTime(), existingInDt);
        addedExisting = true;
      }
      if (existingOutDt && !hasNearbyPunch(existingOutDt)) {
        withExisting.set(existingOutDt.getTime(), existingOutDt);
        addedExisting = true;
      }
      if (addedExisting) {
        const reSummarized = summarizeDayPunches(Array.from(withExisting.values()), group.dateStr, todayIst);
        finalCheckIn = reSummarized.checkIn;
        finalCheckOut = reSummarized.checkOut;
        finalHours = reSummarized.totalHours;
        finalStatus = reSummarized.status;
        finalException = reSummarized.exception;
      }
      if (existing.source === "Manual") {
        finalSource = "Manual";
        finalDevice = existing.deviceUsed || finalDevice;
      }
    }

    const emp = empMap.get(group.employeeId);
    attBulkOps.push({
      updateOne: {
        filter: { employeeId: group.employeeId, date: group.dateStr },
        update: {
          $set: {
            employeeId: group.employeeId,
            employeeName: emp?.name || "Employee",
            department: emp?.department || "Operations",
            branch: emp?.branch || "Headquarters",
            date: group.dateStr,
            checkIn: finalCheckIn,
            checkOut: finalCheckOut,
            totalHours: finalHours,
            status: finalStatus,
            exception: finalException || undefined,
            source: finalSource,
            confirmation: "Confirmed",
            deviceUsed: finalDevice,
            updatedAt: new Date(),
          },
          $setOnInsert: { createdAt: new Date() },
        },
        upsert: true,
      },
    });
  }

  if (attBulkOps.length > 0) {
    await Attendance.bulkWrite(attBulkOps, { ordered: false });
  }

  return {
    processed: punches.length,
    updatedRecords: attBulkOps.length,
    unmappedSaved,
  };
}

/**
 * Triggers an on-demand Cloud ADMS sync by queuing a `DATA QUERY ATTLOG`
 * command for the device and awaiting up to `timeoutMs` for the K30 Pro to
 * upload recent punches through Cloudflare -> Vercel -> MongoDB.
 */
export async function triggerAdmsCloudSync(options?: {
  startDate?: string;
  endDate?: string;
  timeoutMs?: number;
}): Promise<{
  reached: boolean;
  processed: number;
  updatedRecords: number;
  error?: string;
}> {
  const timeoutMs = options?.timeoutMs ?? 21000;
  const todayIst = getISTDateComponents(new Date()).dateStr;
  const endDate = options?.endDate || todayIst;
  const startBase = new Date(`${endDate}T00:00:00Z`);
  startBase.setUTCDate(startBase.getUTCDate() - 3);
  const startDate = options?.startDate || startBase.toISOString().slice(0, 10);

  const dev =
    (await BiometricDevice.findOne({ deviceId: "DEV-01" }).select("_id").lean()) ||
    (await BiometricDevice.findOne({}).select("_id").lean());
  if (!dev) {
    return { reached: false, processed: 0, updatedRecords: 0, error: "No biometric device registered." };
  }

  const startedAt = new Date();
  const cmdId = String((Math.floor(Date.now() / 1000) % 900000) + 10000);
  const cmd = `C:${cmdId}:DATA QUERY ATTLOG StartTime=${startDate} 00:00:00\tEndTime=${endDate} 23:59:59`;

  await BiometricDevice.updateOne(
    { _id: dev._id },
    {
      $set: {
        pendingAdmsCommand: cmd,
        pendingAdmsCommandId: cmdId,
        admsLastBatchCount: 0,
      },
      $unset: { completedAdmsCommandId: "" },
    }
  );

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 600));
    const latest = await BiometricDevice.findById(dev._id)
      .select("completedAdmsCommandId admsLastIngestAt admsLastBatchCount")
      .lean();
    if (!latest) break;

    const cmdCompleted = latest.completedAdmsCommandId === cmdId;
    const ingestedAfterStart =
      latest.admsLastIngestAt && new Date(latest.admsLastIngestAt).getTime() >= startedAt.getTime();

    if (cmdCompleted) {
      const reconciled = await reconcileAllActiveMappings();
      return {
        reached: true,
        processed: latest.admsLastBatchCount || 0,
        updatedRecords: reconciled.updatedRecords,
      };
    }

    if (ingestedAfterStart) {
      // Allow a brief settle for multi-chunk uploads or devicecmd acknowledgement
      await new Promise((r) => setTimeout(r, 1200));
      const settled = await BiometricDevice.findById(dev._id)
        .select("admsLastBatchCount")
        .lean();
      const reconciled = await reconcileAllActiveMappings();
      return {
        reached: true,
        processed: settled?.admsLastBatchCount || latest.admsLastBatchCount || 0,
        updatedRecords: reconciled.updatedRecords,
      };
    }
  }

  return {
    reached: false,
    processed: 0,
    updatedRecords: 0,
    error: "Cloud Sync command queued, but the K30 Pro did not push within 21s. Ensure the terminal is online and retry.",
  };
}
