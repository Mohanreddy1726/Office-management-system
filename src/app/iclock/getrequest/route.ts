import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/db";
import { BiometricDevice } from "@/models/Biometric";
import { getAdmsScheduleState } from "@/lib/adms-schedule";

export const dynamic = "force-dynamic";

function plainText(body: string) {
  return new NextResponse(body, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

/**
 * Scheduled eSSL / ZKTeco ADMS command poll (`GET /iclock/getrequest?SN=<serial>`).
 * - 09:30-10:30 & 17:30-18:30 IST: every 10 mins
 * - 10:30-17:30 IST: every 120 mins
 * - 18:30-21:30 IST: idle until 21:30; 21:30 IST: fetch once; 22:00-09:30 IST: sleep
 */
export async function GET(req: NextRequest) {
  try {
    const url = new URL(req.url);
    const sn = (url.searchParams.get("SN") || "").trim();
    const sched = getAdmsScheduleState();
    const conn = await connectToDatabase();
    if (conn) {
      const filter = sn ? { $or: [{ serialNumber: sn }, { deviceId: "DEV-01" }] } : { deviceId: "DEV-01" };
      const existing: any = await BiometricDevice.findOne(filter)
        .select("_id pendingAdmsCommand lastSync serialNumber admsPollingMode admsLastScheduleMode admsLastScheduleSlot")
        .sort({ serialNumber: -1 })
        .lean();

      if (existing) {
        if (existing.pendingAdmsCommand) {
          const popped: any = await BiometricDevice.findOneAndUpdate(
            { _id: existing._id },
            {
              $set: {
                status: "Online",
                lastSync: new Date(),
                admsPollingMode: "scheduled",
                ...(sn ? { serialNumber: sn } : {}),
              },
              $unset: { pendingAdmsCommand: "" },
            }
          ).lean();
          if (popped?.pendingAdmsCommand) {
            return plainText(popped.pendingAdmsCommand);
          }
        }

        // Trigger active slot query first so mode boundary transitions never miss a fetch
        if (sched.isActive && existing.admsLastScheduleSlot !== sched.slotKey) {
          const claimed = await BiometricDevice.findOneAndUpdate(
            { _id: existing._id, admsLastScheduleSlot: { $ne: sched.slotKey } },
            {
              $set: {
                admsLastScheduleSlot: sched.slotKey,
                status: "Online",
                lastSync: new Date(),
                ...(sn ? { serialNumber: sn } : {}),
              },
            }
          ).lean();
          if (claimed) {
            const cmdId = String((Math.floor(Date.now() / 1000) % 80000) + 10000);
            return plainText(
              `C:${cmdId}:DATA QUERY ATTLOG StartTime=${sched.dateStr} 00:00:00\tEndTime=${sched.dateStr} 23:59:59`
            );
          }
        }

        // Apply dynamic hardware Delay & TransInterval whenever entering a new IST window
        if (existing.admsLastScheduleMode !== sched.mode || existing.admsPollingMode !== "scheduled") {
          await BiometricDevice.updateOne(
            { _id: existing._id },
            {
              $set: {
                admsPollingMode: "scheduled",
                admsLastScheduleMode: sched.mode,
                ...(sched.isActive ? {} : { admsLastScheduleSlot: sched.slotKey }),
                status: "Online",
                lastSync: new Date(),
                ...(sn ? { serialNumber: sn } : {}),
              },
            }
          );
          const cmdId = String((Math.floor(Date.now() / 1000) % 80000) + 10000);
          return plainText(
            `C:${cmdId}:SET OPTION Delay=${sched.delaySeconds}\tErrorDelay=${sched.errorDelay}\tTransInterval=${sched.transInterval}\tRealtime=0`
          );
        }

        const lastSyncMs = existing.lastSync ? new Date(existing.lastSync).getTime() : 0;
        if (!lastSyncMs || Date.now() - lastSyncMs > 3_600_000 || (sn && existing.serialNumber !== sn)) {
          await BiometricDevice.updateOne(
            { _id: existing._id },
            { $set: { status: "Online", lastSync: new Date(), ...(sn ? { serialNumber: sn } : {}) } }
          );
        }
      }
    }
  } catch (err) {
    console.error("[ADMS GET /iclock/getrequest error]", err);
  }
  return plainText("OK");
}

export async function POST(req: NextRequest) {
  return GET(req);
}
