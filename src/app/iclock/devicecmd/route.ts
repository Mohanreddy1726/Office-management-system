import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/db";
import { BiometricDevice } from "@/models/Biometric";

export const dynamic = "force-dynamic";

function okText() {
  return new NextResponse("OK", {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

/**
 * Lightweight eSSL / ZKTeco ADMS command acknowledgement endpoint (`POST /iclock/devicecmd?SN=<serial>`).
 */
export async function POST(req: NextRequest) {
  try {
    const url = new URL(req.url);
    const sn = (url.searchParams.get("SN") || "").trim();
    const body = await req.text().catch(() => "");
    const idMatch = /(?:^|&)ID=(\d+)/i.exec(body.trim());
    const cmdId = idMatch?.[1] || null;
    const conn = await connectToDatabase();
    if (conn) {
      const filter = sn ? { $or: [{ serialNumber: sn }, { deviceId: "DEV-01" }] } : { deviceId: "DEV-01" };
      await BiometricDevice.updateOne(filter, {
        $set: {
          status: "Online",
          lastSync: new Date(),
          ...(sn ? { serialNumber: sn } : {}),
          ...(cmdId ? { completedAdmsCommandId: cmdId } : {}),
        },
      });
    }
  } catch (err) {
    console.error("[ADMS POST /iclock/devicecmd error]", err);
  }
  return okText();
}

export async function GET(req: NextRequest) {
  return POST(req);
}
