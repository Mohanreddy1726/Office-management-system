import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/db";
import { touchAdmsDeviceHeartbeat } from "@/lib/biometric-sync";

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
 * eSSL / ZKTeco ADMS heartbeat & pending command poll:
 * GET /iclock/getrequest?SN=<serial>
 */
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const sn = (searchParams.get("SN") || "").trim();
    const conn = await connectToDatabase();
    if (conn) {
      await touchAdmsDeviceHeartbeat(sn || null);
    }
  } catch (err) {
    console.error("[ADMS GET /iclock/getrequest error]", err);
  }
  return okText();
}

export async function POST(req: NextRequest) {
  return GET(req);
}
