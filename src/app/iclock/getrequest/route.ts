import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/db";
import { popPendingAdmsCommand } from "@/lib/biometric-sync";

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
 * eSSL / ZKTeco ADMS heartbeat & pending command poll:
 * GET /iclock/getrequest?SN=<serial>
 */
export async function GET(req: NextRequest) {
  try {
    const url = new URL(req.url);
    const sn = (url.searchParams.get("SN") || "").trim();
    const conn = await connectToDatabase();
    if (conn) {
      const cmd = await popPendingAdmsCommand(sn || null, `GET ${url.pathname}${url.search}`);
      if (cmd) {
        return plainText(cmd);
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
