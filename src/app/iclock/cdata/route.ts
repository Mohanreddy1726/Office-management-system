import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/db";
import { getAdmsScheduleState } from "@/lib/adms-schedule";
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
    const url = new URL(req.url);
    const { searchParams } = url;
    const sn = (searchParams.get("SN") || "DEV-01").trim();

    let attStamp = "0";
    const conn = await connectToDatabase();
    if (conn) {
      const meta = await touchAdmsDeviceHeartbeat(sn, null, `GET ${url.pathname}${url.search}`);
      attStamp = meta.admsAttStamp || "0";
    }

    const sched = getAdmsScheduleState();
    const lines = [
      `GET OPTION FROM: ${sn}`,
      `ATTLOGStamp=${attStamp}`,
      "OPERLOGStamp=9999",
      "ATTPHOTOStamp=None",
      `ErrorDelay=${sched.errorDelay}`,
      `Delay=${sched.delaySeconds}`,
      `TransTimes=${sched.transTimes}`,
      `TransInterval=${sched.transInterval}`,
      "TransFlag=TransData AttLog OpLog EnrollUser ChgUser",
      "TimeZone=330",
      "Realtime=0",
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
    const url = new URL(req.url);
    const { searchParams } = url;
    const sn = (searchParams.get("SN") || "DEV-01").trim();
    const table = (searchParams.get("table") || searchParams.get("tablename") || "").trim().toUpperCase();
    const stamp = searchParams.get("Stamp") || searchParams.get("ATTLOGStamp") || "";

    const rawBody = await req.text();
    const conn = await connectToDatabase();
    if (!conn) {
      return plainText("ERROR: DB unavailable", 500);
    }

    const bodySample = rawBody.replace(/\s+/g, " ").slice(0, 90);
    if (table && table !== "ATTLOG") {
      await touchAdmsDeviceHeartbeat(sn, null, `POST ${url.pathname}${url.search} body=${bodySample}`);
      return plainText("OK");
    }

    const punches = parseAdmsAttLogPayload(rawBody);
    const rawFirstLine = rawBody.split(/\r?\n/).find((l) => l.trim().length > 0)?.trim().slice(0, 120) || "";
    const result = await ingestAdmsAttendancePunches({
      serialNumber: sn,
      attStamp: stamp && stamp !== "9999" ? stamp : null,
      punches,
      rawSample: rawFirstLine ? `ATTLOG(${punches.length}): ${rawFirstLine}` : null,
    });
    console.log(`[ADMS POST /iclock/cdata] sn=${sn} table=${table || "ATTLOG"} stamp=${stamp} parsed=${punches.length} updated=${result.updatedRecords} sample="${rawFirstLine}"`);

    return plainText(`OK: ${punches.length}`);
  } catch (err: any) {
    console.error("[ADMS POST /iclock/cdata error]", err);
    return plainText("OK: 0");
  }
}
