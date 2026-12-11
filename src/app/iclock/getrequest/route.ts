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
 * Avoids importing node-zklib/heavy models and limits DB writes to once per 15 min when idle.
 */
export async function GET(req: NextRequest) {
  try {
    const url = new URL(req.url);
    const sn = (url.searchParams.get("SN") || "").trim();
    const conn = await connectToDatabase();
    if (conn) {
      const filter = sn ? { $or: [{ serialNumber: sn }, { deviceId: "DEV-01" }] } : { deviceId: "DEV-01" };
      const existing: any = await BiometricDevice.findOne(filter)
        .select("_id pendingAdmsCommand lastSync serialNumber")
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
                ...(sn ? { serialNumber: sn } : {}),
              },
              $unset: { pendingAdmsCommand: "" },
            }
          ).lean();
          if (popped?.pendingAdmsCommand) {
            return plainText(popped.pendingAdmsCommand);
          }
        }

        const lastSyncMs = existing.lastSync ? new Date(existing.lastSync).getTime() : 0;
        if (!lastSyncMs || Date.now() - lastSyncMs > 900_000 || (sn && existing.serialNumber !== sn)) {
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
