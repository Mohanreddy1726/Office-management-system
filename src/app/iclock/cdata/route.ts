import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/db";
import {
  ingestAdmsAttendancePunches,
  parseAdmsAttLogPayload,
  touchAdmsDeviceHeartbeat,
} from "@/lib/biometric-sync";

export const dynamic = "force-dynamic";

function plainText(body: string, status = 200) {
  return new NextResponse(body, {
    status,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

/**
 * eSSL / ZKTeco ADMS initial handshake and config poll:
 * GET /iclock/cdata?SN=<serial>&options=all&pushver=...
 */
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const sn = (searchParams.get("SN") || "DEV-01").trim();

    let attStamp = "0";
    const conn = await connectToDatabase();
    if (conn) {
      const meta = await touchAdmsDeviceHeartbeat(sn);
      attStamp = meta.admsAttStamp || "0";
    }

    const lines = [
      `GET OPTION FROM: ${sn}`,
      `ATTLOGStamp=${attStamp}`,
      "OPERLOGStamp=9999",
      "ATTPHOTOStamp=None",
      "ErrorDelay=30",
      "Delay=10",
      "TransTimes=00:00;14:05",
      "TransInterval=1",
      "TransFlag=TransData AttLog OpLog EnrollUser ChgUser",
      "TimeZone=330",
      "Realtime=1",
      "Encrypt=None",
      "ServerVer=2.2.14",
    ];

    return plainText(lines.join("\r\n"));
  } catch (err: any) {
    console.error("[ADMS GET /iclock/cdata error]", err);
    return plainText("OK");
  }
}

/**
 * eSSL / ZKTeco ADMS push endpoint:
 * POST /iclock/cdata?SN=<serial>&table=ATTLOG&Stamp=<stamp>
 */
export async function POST(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const sn = (searchParams.get("SN") || "DEV-01").trim();
    const table = (searchParams.get("table") || "").trim().toUpperCase();
    const stamp = searchParams.get("Stamp") || searchParams.get("ATTLOGStamp") || "";

    const rawBody = await req.text();
    const conn = await connectToDatabase();
    if (!conn) {
      return plainText("ERROR: DB unavailable", 500);
    }

    if (table && table !== "ATTLOG") {
      await touchAdmsDeviceHeartbeat(sn);
      return plainText("OK");
    }

    const punches = parseAdmsAttLogPayload(rawBody);
    const result = await ingestAdmsAttendancePunches({
      serialNumber: sn,
      attStamp: stamp && stamp !== "9999" ? stamp : null,
      punches,
    });
    console.log(`[ADMS POST /iclock/cdata] sn=${sn} table=${table || "ATTLOG"} stamp=${stamp} parsed=${punches.length} updated=${result.updatedRecords}`);

    return plainText(`OK: ${punches.length}`);
  } catch (err: any) {
    console.error("[ADMS POST /iclock/cdata error]", err);
    return plainText("OK: 0");
  }
}
