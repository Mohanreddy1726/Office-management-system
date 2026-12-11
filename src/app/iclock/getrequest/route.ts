import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/db";
import { BiometricDevice } from "@/models/Biometric";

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
 * Lightweight eSSL / ZKTeco ADMS command poll (`GET /iclock/getrequest?SN=<serial>`).
 * Automatic periodic polling is disabled; pushes SET OPTION Delay=86400 once if a device
 * still carries an older fast-polling interval in RAM, and limits idle DB writes to 1/hour.
 */
export async function GET(req: NextRequest) {
  try {
    const url = new URL(req.url);
    const sn = (url.searchParams.get("SN") || "").trim();
    const conn = await connectToDatabase();
    if (conn) {
      const filter = sn ? { $or: [{ serialNumber: sn }, { deviceId: "DEV-01" }] } : { deviceId: "DEV-01" };
      const existing: any = await BiometricDevice.findOne(filter)
        .select("_id pendingAdmsCommand lastSync serialNumber admsPollingMode")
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
                admsPollingMode: "manual",
                ...(sn ? { serialNumber: sn } : {}),
              },
              $unset: { pendingAdmsCommand: "" },
            }
          ).lean();
          if (popped?.pendingAdmsCommand) {
            return plainText(popped.pendingAdmsCommand);
          }
        }

        // Disable automatic fast-polling in live terminal RAM once without requiring a device reboot
        if (existing.admsPollingMode !== "manual") {
          await BiometricDevice.updateOne(
            { _id: existing._id },
            {
              $set: {
                admsPollingMode: "manual",
                status: "Online",
                lastSync: new Date(),
                ...(sn ? { serialNumber: sn } : {}),
              },
            }
          );
          return plainText("C:9001:SET OPTION Delay=86400\tErrorDelay=3600\tTransInterval=0\tRealtime=0");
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
