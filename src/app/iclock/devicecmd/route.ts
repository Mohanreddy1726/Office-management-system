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
 * eSSL / ZKTeco ADMS command acknowledgement endpoint:
 * POST /iclock/devicecmd?SN=<serial>
 */
export async function POST(req: NextRequest) {
  try {
    const url = new URL(req.url);
    const sn = (url.searchParams.get("SN") || "").trim();
    const body = await req.text().catch(() => "");
    const conn = await connectToDatabase();
    if (conn) {
      await touchAdmsDeviceHeartbeat(sn || null, null, `POST ${url.pathname}${url.search} body=${body.slice(0, 80)}`);
    }
  } catch (err) {
    console.error("[ADMS POST /iclock/devicecmd error]", err);
  }
  return okText();
}

export async function GET(req: NextRequest) {
  return POST(req);
}
