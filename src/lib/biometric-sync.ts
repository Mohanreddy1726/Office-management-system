import { Attendance } from "@/models/Attendance";
import { BiometricMapping, BiometricDevice, UnmappedPunch } from "@/models/Biometric";
import { Employee } from "@/models/Employee";
import { SyncJob } from "@/models/SyncJob";
import net from "net";
import { classifyLoginTime, computeWorkedMinutes, minutesToExactHours, parseTimeToMinutes } from "@/lib/policies";

async function loadZkLib() {
  const mod: any = await import("node-zklib");
  return mod?.default || mod;
}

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

export type BiometricPunchType = "CheckIn" | "CheckOut" | "Unknown";

export interface BiometricPunchEntry {
  punchTime: Date;
  punchType?: BiometricPunchType;
}

/**
 * Maps ADMS ATTLOG column 2 (`Status`) / punch-state codes from eSSL / ZKTeco devices
 * into CheckIn / CheckOut / Unknown:
 * - 0 = Check-In, 3 = Break-In, 4 = OT-In
 * - 1 = Check-Out, 2 = Break-Out, 5 = OT-Out
 */
export function mapAdmsStatusToPunchType(rawStatus?: string | null): BiometricPunchType {
  const s = String(rawStatus ?? "").trim().toUpperCase();
  if (!s) return "Unknown";
  if (s === "0" || s === "3" || s === "4" || s === "I" || s === "IN" || s === "CHECKIN" || s === "CHECK-IN") {
    return "CheckIn";
  }
  if (s === "1" || s === "2" || s === "5" || s === "O" || s === "OUT" || s === "CHECKOUT" || s === "CHECK-OUT") {
    return "CheckOut";
  }
  return "Unknown";
}

/**
 * Summarizes an array of punches for a single IST day.
 * - When explicit `CheckIn` / `CheckOut` punch types exist (e.g. from the machine's
 *   Check-In / Check-Out selection), uses those selections directly instead of guessing from time of day.
 * - Falls back to timestamp ordering / 14:00 cutoff only for legacy `Unknown` punches without state metadata.
 */
export function summarizeDayPunches(
  rawPunches: Array<Date | BiometricPunchEntry>,
  dateStr: string,
  todayDateStr: string = getISTDateComponents(new Date()).dateStr
): {
  checkIn: string | null;
  checkOut: string | null;
  totalHours: number;
  status: "Present" | "Late" | "Half-day";
  exception: string;
} {
  const entries: Array<{ punchTime: Date; punchType: BiometricPunchType }> = rawPunches
    .map((item) =>
      item instanceof Date
        ? { punchTime: item, punchType: "Unknown" as BiometricPunchType }
        : { punchTime: item.punchTime, punchType: item.punchType || "Unknown" }
    )
    .filter((item) => item.punchTime && !isNaN(item.punchTime.getTime()))
    .sort((a, b) => a.punchTime.getTime() - b.punchTime.getTime());

  const checkIns = entries.filter((e) => e.punchType === "CheckIn").map((e) => e.punchTime);
  const checkOuts = entries.filter((e) => e.punchType === "CheckOut").map((e) => e.punchTime);
  const unknowns = entries.filter((e) => e.punchType === "Unknown").map((e) => e.punchTime);

  let inDt: Date | null = null;
  let outDt: Date | null = null;

  if (checkIns.length > 0 || checkOuts.length > 0) {
    // Honor explicit machine Check-In / Check-Out selections
    inDt = checkIns.length > 0 ? checkIns[0] : null;
    outDt = checkOuts.length > 0 ? checkOuts[checkOuts.length - 1] : null;

    // Pair with an unlabelled historical punch on the same day if only one side was explicitly tagged
    if (inDt && !outDt && unknowns.length > 0) {
      const candidateOut = [...unknowns].reverse().find((d) => d.getTime() - inDt!.getTime() >= 2 * 60 * 1000);
      if (candidateOut) outDt = candidateOut;
    } else if (!inDt && outDt && unknowns.length > 0) {
      const candidateIn = unknowns.find((d) => outDt!.getTime() - d.getTime() >= 2 * 60 * 1000);
      if (candidateIn) inDt = candidateIn;
    }
  } else if (unknowns.length > 0) {
    // Pure legacy/TCP fallback where punch state is Unknown
    const first = unknowns[0];
    const last = unknowns[unknowns.length - 1];
    if (unknowns.length > 1 && last.getTime() - first.getTime() >= 2 * 60 * 1000) {
      inDt = first;
      outDt = last;
    } else {
      const comp = getISTDateComponents(first);
      const mins = comp.hour24 * 60 + comp.minute;
      if (mins >= 14 * 60) {
        outDt = first;
      } else {
        inDt = first;
      }
    }
  }

  if (inDt && outDt) {
    const checkIn = getISTDateComponents(inDt).timeStr;
    const checkOut = getISTDateComponents(outDt).timeStr;
    const exactMins = computeWorkedMinutes(checkIn, checkOut, 0);
    const totalHours = minutesToExactHours(exactMins);
    const loginClass = classifyLoginTime(checkIn);
    let status: "Present" | "Late" | "Half-day" =
      loginClass.status === "Half Day" ? "Half-day" : loginClass.status;
    if (totalHours > 0 && totalHours < 4.5) {
      status = "Half-day";
    }
    return { checkIn, checkOut, totalHours, status, exception: "" };
  }

  if (outDt && !inDt) {
    return {
      checkIn: null,
      checkOut: getISTDateComponents(outDt).timeStr,
      totalHours: 0,
      status: "Half-day",
      exception: "Missed Check-In",
    };
  }

  if (inDt && !outDt) {
    const checkIn = getISTDateComponents(inDt).timeStr;
    const loginClass = classifyLoginTime(checkIn);
    const status: "Present" | "Late" | "Half-day" =
      loginClass.status === "Half Day" ? "Half-day" : loginClass.status;
    return {
      checkIn,
      checkOut: null,
      totalHours: 0,
      status,
      exception: dateStr < todayDateStr ? "Missed Check-Out" : "",
    };
  }

  return { checkIn: null, checkOut: null, totalHours: 0, status: "Half-day", exception: "" };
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

  const punchesList: BiometricPunchEntry[] = [];

  // 1. Try to connect to live physical terminal only if reachable on LAN
  try {
    const dev = await BiometricDevice.findOne({ deviceId: "DEV-01" });
    const targetIp = dev?.ipAddress || "192.168.29.201";
    const targetPort = dev?.port || 4370;
    const reachable = await checkTcpPort(targetIp, targetPort, 1200);
    if (reachable) {
      const ZKLib = await loadZkLib();
      const zk = new ZKLib(targetIp, targetPort, 4000, 2000, 0, "tcp");
      await zk.createSocket();
      const logsRes = await zk.getAttendances();
      await zk.disconnect();

      if (Array.isArray(logsRes?.data)) {
        for (const log of logsRes.data) {
          if (String(log.deviceUserId).trim() === cleanBioId && log.recordTime) {
            const d = new Date(log.recordTime);
            if (!isNaN(d.getTime()) && d.getFullYear() >= 2020) {
              punchesList.push({ punchTime: d, punchType: "Unknown" });
            }
          }
        }
      }
    }
  } catch {
    // Machine unreachable from current host (e.g. cloud deployment), fallback to DB
  }

  // 2. Also retrieve stored punches from MongoDB Atlas (preserving explicit CheckIn / CheckOut punchType)
  const dbPunches = await UnmappedPunch.find({ biometricId: cleanBioId })
    .select("punchTime punchType")
    .lean();
  const seenTs = new Map<number, BiometricPunchEntry>();
  for (const p of punchesList) {
    seenTs.set(p.punchTime.getTime(), p);
  }
  for (const p of dbPunches) {
    if (p.punchTime) {
      const d = new Date(p.punchTime);
      if (!isNaN(d.getTime()) && d.getFullYear() >= 2020) {
        const pt: BiometricPunchType =
          p.punchType === "CheckIn" || p.punchType === "CheckOut" ? p.punchType : "Unknown";
        const existing = seenTs.get(d.getTime());
        if (!existing || (existing.punchType === "Unknown" && pt !== "Unknown")) {
          seenTs.set(d.getTime(), { punchTime: d, punchType: pt });
        }
      }
    }
  }
  const mergedPunches = Array.from(seenTs.values());

  if (mergedPunches.length === 0) return 0;

  // Group punches by IST date YYYY-MM-DD
  const dayGroups = new Map<string, BiometricPunchEntry[]>();
  for (const entry of mergedPunches) {
    const { dateStr } = getISTDateComponents(entry.punchTime);
    if (!dayGroups.has(dateStr)) dayGroups.set(dateStr, []);
    dayGroups.get(dateStr)!.push(entry);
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
    .select("biometricId punchTime punchType")
    .lean();

  if (pendingPunches.length === 0) return { processedPunches: 0, updatedRecords: 0 };

  const pinToMapping = new Map(activeMappings.map((m) => [String(m.biometricId).trim(), m]));
  const employees = await Employee.find({}, "employeeId name department branch").lean();
  const empMap = new Map(employees.map((e) => [e.employeeId, e]));

  const dayGroups = new Map<string, { employeeId: string; date: string; punches: BiometricPunchEntry[] }>();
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
    const pt: BiometricPunchType =
      p.punchType === "CheckIn" || p.punchType === "CheckOut" ? p.punchType : "Unknown";
    dayGroups.get(key)!.punches.push({ punchTime: d, punchType: pt });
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
    const ZKLib = await loadZkLib();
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
      await new Promise((r) => setTimeout(r, 900));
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
  extraSet?: Record<string, any>,
  pushDebugLog?: string | null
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
    const staleSync = !dev.lastSync || Date.now() - new Date(dev.lastSync).getTime() > 900_000;
    const needsWrite = Boolean(
      isValidAttStamp || extraSet || pushDebugLog || staleSync || (sn && (dev as any).serialNumber !== sn)
    );
    if (needsWrite) {
      const updateFields: Record<string, any> = {
        status: "Online",
        lastSync: new Date(),
        ...(extraSet || {}),
      };
      if (sn) updateFields.serialNumber = sn;
      if (isValidAttStamp) updateFields.admsAttStamp = attStamp;
      const updateOp: Record<string, any> = { $set: updateFields };
      if (pushDebugLog) {
        updateOp.$push = {
          admsDebugLogs: {
            $each: [`[${getISTDateComponents(new Date()).timeStr}] ${pushDebugLog}`],
            $slice: -15,
          },
        };
      }
      await BiometricDevice.updateOne({ _id: dev._id }, updateOp);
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
export function parseAdmsAttLogPayload(
  rawBody: string
): Array<{ biometricId: string; punchTime: Date; punchType: BiometricPunchType; rawStatus: string }> {
  const results: Array<{ biometricId: string; punchTime: Date; punchType: BiometricPunchType; rawStatus: string }> = [];
  if (!rawBody) return results;

  const lines = rawBody.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    // Standard ADMS separates fields by tab: PIN\tYYYY-MM-DD HH:MM:SS\tStatus\tVerify\tWorkCode
    const parts = line.includes("\t") ? line.split("\t") : line.split(/\s{2,}/);
    let pin = (parts[0] || "").trim();
    let tsRaw = (parts[1] || "").trim();
    let statusRaw = (parts[2] || "").trim();

    // Fallback if separated by single space: PIN YYYY-MM-DD HH:MM:SS Status ...
    if (!tsRaw) {
      const m = /^(\S+)\s+(\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}:\d{2})(?:\s+(\S+))?/.exec(line);
      if (m) {
        pin = m[1].trim();
        tsRaw = m[2].trim();
        statusRaw = (m[3] || "").trim();
      }
    }

    if (!pin || !tsRaw) continue;
    const normalizedIso = `${tsRaw.replace(" ", "T")}+05:30`;
    const punchTime = new Date(normalizedIso);
    if (isNaN(punchTime.getTime()) || punchTime.getFullYear() < 2020) continue;

    results.push({
      biometricId: pin,
      punchTime,
      punchType: mapAdmsStatusToPunchType(statusRaw),
      rawStatus: statusRaw,
    });
  }

  return results;
}

/**
 * Ingests real-time or batched punches pushed via eSSL ADMS (`POST /iclock/cdata`).
 */
export async function ingestAdmsAttendancePunches(input: {
  serialNumber?: string | null;
  attStamp?: string | null;
  punches: Array<{ biometricId: string; punchTime: Date; punchType?: BiometricPunchType; rawStatus?: string }>;
  rawSample?: string | null;
}): Promise<{ processed: number; updatedRecords: number; unmappedSaved: number }> {
  const punches = input.punches || [];
  const devMeta = await touchAdmsDeviceHeartbeat(
    input.serialNumber,
    input.attStamp,
    null,
    {
      admsLastBatchCount: punches.length,
      admsLastIngestAt: new Date(),
    },
    input.rawSample || null
  );
  if (punches.length === 0) {
    return { processed: 0, updatedRecords: 0, unmappedSaved: 0 };
  }

  const recentCutoffIso = getISTDateComponents(new Date(Date.now() - 35 * 86400000)).dateStr;
  const uniquePins = Array.from(new Set(punches.map((p) => String(p.biometricId).trim()).filter(Boolean)));
  let minPunchMs = Infinity;
  let maxPunchMs = -Infinity;
  for (const p of punches) {
    const t = p.punchTime.getTime();
    if (t < minPunchMs) minPunchMs = t;
    if (t > maxPunchMs) maxPunchMs = t;
  }

  const [mappings, existingPunches] = await Promise.all([
    BiometricMapping.find({ status: "Active", biometricId: { $in: uniquePins } })
      .select("biometricId employeeId")
      .lean(),
    isFinite(minPunchMs)
      ? UnmappedPunch.find({
          biometricId: { $in: uniquePins },
          punchTime: { $gte: new Date(minPunchMs), $lte: new Date(maxPunchMs) },
        })
          .select("biometricId punchTime punchType resolved")
          .lean()
      : Promise.resolve([]),
  ]);

  const pinToMapping = new Map(mappings.map((m) => [String(m.biometricId).trim(), m]));
  const existingPunchMap = new Map<string, { punchType?: string; resolved?: boolean }>();
  for (const ep of existingPunches as any[]) {
    if (!ep.punchTime) continue;
    existingPunchMap.set(`${String(ep.biometricId).trim()}_${new Date(ep.punchTime).getTime()}`, {
      punchType: ep.punchType,
      resolved: Boolean(ep.resolved),
    });
  }

  const unmappedBulk: any[] = [];
  const touchedGroups = new Map<
    string,
    { employeeId: string; biometricId: string; dateStr: string; punches: BiometricPunchEntry[] }
  >();
  let unmappedSaved = 0;

  for (const p of punches) {
    const pin = String(p.biometricId).trim();
    const punchType: BiometricPunchType = p.punchType || "Unknown";
    const { dateStr } = getISTDateComponents(p.punchTime);
    const mapping = pinToMapping.get(pin);
    const prevPunch = existingPunchMap.get(`${pin}_${p.punchTime.getTime()}`);
    const isResolvedTarget = Boolean(mapping);
    const alreadyStoredSame =
      prevPunch &&
      prevPunch.resolved === isResolvedTarget &&
      (prevPunch.punchType === punchType || punchType === "Unknown");

    if (alreadyStoredSame) {
      continue;
    }

    if (mapping) {
      unmappedBulk.push({
        updateOne: {
          filter: { biometricId: pin, punchTime: p.punchTime },
          update: {
            $set: {
              deviceId: devMeta.deviceId,
              biometricId: pin,
              punchTime: p.punchTime,
              punchType,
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
      touchedGroups.get(key)!.punches.push({ punchTime: p.punchTime, punchType });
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
              punchType,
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

  const [employees, existingAttDocs, storedDayPunches] = await Promise.all([
    Employee.find({ employeeId: { $in: candidateEmpIds } }, "employeeId name department branch").lean(),
    Attendance.find({ employeeId: { $in: candidateEmpIds }, date: { $in: candidateDates } }).lean(),
    UnmappedPunch.find({
      biometricId: { $in: candidatePins },
      punchTime: { $gte: minDayStart, $lte: maxDayEnd },
    })
      .select("biometricId punchTime punchType")
      .lean(),
  ]);

  const empMap = new Map(employees.map((e) => [e.employeeId, e]));

  const existingAttMap = new Map(
    existingAttDocs.map((doc: any) => [`${doc.employeeId}_${doc.date}`, doc])
  );

  const storedPunchMap = new Map<string, BiometricPunchEntry[]>();
  for (const sp of storedDayPunches) {
    if (!sp.punchTime) continue;
    const d = new Date(sp.punchTime);
    if (isNaN(d.getTime())) continue;
    const { dateStr } = getISTDateComponents(d);
    const k = `${String(sp.biometricId).trim()}_${dateStr}`;
    if (!storedPunchMap.has(k)) storedPunchMap.set(k, []);
    const pt: BiometricPunchType =
      sp.punchType === "CheckIn" || sp.punchType === "CheckOut" ? sp.punchType : "Unknown";
    storedPunchMap.get(k)!.push({ punchTime: d, punchType: pt });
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

    const mergedMap = new Map<number, BiometricPunchEntry>();
    for (const entry of storedPunchMap.get(`${group.biometricId}_${group.dateStr}`) || []) {
      mergedMap.set(entry.punchTime.getTime(), entry);
    }
    for (const entry of group.punches) {
      const prev = mergedMap.get(entry.punchTime.getTime());
      if (!prev || (prev.punchType === "Unknown" && entry.punchType && entry.punchType !== "Unknown")) {
        mergedMap.set(entry.punchTime.getTime(), entry);
      }
    }

    let combinedEntries = Array.from(mergedMap.values()).sort(
      (a, b) => a.punchTime.getTime() - b.punchTime.getTime()
    );

    if (existing) {
      const hasNearbyPunch = (dt: Date) =>
        combinedEntries.some((entry) => Math.abs(entry.punchTime.getTime() - dt.getTime()) < 90_000);

      const existingInDt = istDateTimeFromTimeLabel(group.dateStr, existing.checkIn);
      const existingOutDt = istDateTimeFromTimeLabel(group.dateStr, existing.checkOut);
      if (existingInDt && !hasNearbyPunch(existingInDt)) {
        combinedEntries.push({ punchTime: existingInDt, punchType: "CheckIn" });
      }
      if (existingOutDt && !hasNearbyPunch(existingOutDt)) {
        combinedEntries.push({ punchTime: existingOutDt, punchType: "CheckOut" });
      }
    }

    const summary = summarizeDayPunches(combinedEntries, group.dateStr, todayIst);

    let finalCheckIn = summary.checkIn;
    let finalCheckOut = summary.checkOut;
    let finalHours = summary.totalHours;
    let finalStatus = summary.status;
    let finalException = summary.exception;
    let finalSource: "Biometric" | "Manual" = "Biometric";
    let finalDevice = devMeta.name || "eSSL K30 Pro - Main Office";

    if (existing?.source === "Manual") {
      finalSource = "Manual";
      finalDevice = existing.deviceUsed || finalDevice;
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
 * Manual On-Demand Cloud Sync (Zero 24/7 ADMS polling & zero long Vercel CPU spin loops):
 * 1. If running on office LAN/local server, connects directly to eSSL K30 Pro TCP port.
 * 2. Otherwise dispatches a short on-demand SyncJob to the Office Biometric Bridge (MongoDB Change Streams).
 * 3. Also queues a manual ADMS `DATA QUERY ATTLOG` command and immediately reconciles any stored unresolved punches.
 */
export async function executeManualCloudSync(options?: {
  startDate?: string;
  endDate?: string;
  requestedBy?: string;
  bridgeTimeoutMs?: number;
}): Promise<{
  reached: boolean;
  processed: number;
  updatedRecords: number;
  syncedFrom: "lan_tcp" | "bridge" | "adms_reconcile" | "queued";
  error?: string;
}> {
  const todayIst = getISTDateComponents(new Date()).dateStr;
  const endDate = options?.endDate || todayIst;
  const startBase = new Date(`${endDate}T00:00:00Z`);
  startBase.setUTCDate(startBase.getUTCDate() - 3);
  const startDate = options?.startDate || startBase.toISOString().slice(0, 10);

  const dev: any =
    (await BiometricDevice.findOne({ deviceId: "DEV-01" }).select("_id deviceId ipAddress port").lean()) ||
    (await BiometricDevice.findOne({}).select("_id deviceId ipAddress port").lean());

  const isVercelCloud = Boolean(process.env.VERCEL || process.env.VERCEL_ENV);

  // 1. Direct LAN TCP connect when not running inside Vercel Cloud
  if (!isVercelCloud && dev?.ipAddress) {
    const directRes = await syncLiveBiometricHardware(dev.ipAddress, dev.port || 4370, {
      recentOnlyDays: 4,
      connectTimeoutMs: 1500,
    });
    if (directRes.success) {
      return {
        reached: true,
        processed: directRes.recentLogsChecked ?? directRes.totalLogs ?? 0,
        updatedRecords: directRes.updatedRecords,
        syncedFrom: "lan_tcp",
      };
    }
  }

  // 2. Wake Office Biometric Bridge via MongoDB Change Streams (0% idle CPU)
  const bridgeRes = await dispatchBiometricSyncThroughBridge({
    action: "sync_biometric",
    deviceId: dev?.deviceId || "DEV-01",
    ipAddress: dev?.ipAddress,
    port: dev?.port || 4370,
    requestedBy: options?.requestedBy || "Cloud Sync",
    timeoutMs: options?.bridgeTimeoutMs ?? 9000,
  });

  if (bridgeRes.reached) {
    return {
      reached: true,
      processed: bridgeRes.summary?.recentLogsChecked ?? bridgeRes.summary?.totalLogs ?? 0,
      updatedRecords: bridgeRes.summary?.updatedRecords ?? 0,
      syncedFrom: "bridge",
    };
  }

  // 3. Queue manual ADMS DATA QUERY ATTLOG and immediately reconcile any stored ADMS punches
  if (dev?._id) {
    const cmdId = String((Math.floor(Date.now() / 1000) % 900000) + 10000);
    const cmd = `C:${cmdId}:DATA QUERY ATTLOG StartTime=${startDate} 00:00:00\tEndTime=${endDate} 23:59:59`;
    await BiometricDevice.updateOne(
      { _id: dev._id },
      {
        $set: {
          pendingAdmsCommand: cmd,
          pendingAdmsCommandId: cmdId,
          admsPollingMode: "scheduled",
        },
        $unset: { completedAdmsCommandId: "" },
      }
    ).catch(() => {});
  }

  const hasUnresolved = await UnmappedPunch.exists({ resolved: false });
  if (hasUnresolved) {
    const reconciled = await reconcileAllActiveMappings();
    if (reconciled.updatedRecords > 0 || reconciled.processedPunches > 0) {
      return {
        reached: true,
        processed: reconciled.processedPunches,
        updatedRecords: reconciled.updatedRecords,
        syncedFrom: "adms_reconcile",
      };
    }
  }

  return {
    reached: false,
    processed: 0,
    updatedRecords: 0,
    syncedFrom: "queued",
    error:
      "Office Biometric Bridge is offline and auto ADMS polling is disabled. Start RenDesk Biometric Bridge on the office PC for instant on-demand Cloud Sync, or send punches directly from the terminal.",
  };
}
