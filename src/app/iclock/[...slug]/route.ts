import { NextRequest, NextResponse } from "next/server";
import { GET as getRequestGet } from "../getrequest/route";
import { POST as deviceCmdPost } from "../devicecmd/route";
import { getAdmsScheduleState } from "@/lib/adms-schedule";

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

async function handleAdmsFallback(
  req: NextRequest,
  context: { params: Promise<{ slug: string[] }> | { slug: string[] } }
) {
  const resolved = await context.params;
  const subPath = (resolved?.slug || []).join("/").toLowerCase();
  const { searchParams } = new URL(req.url);

  if (subPath === "cdata.aspx" || subPath === "querydata" || subPath === "querydata.aspx") {
    const { GET: cdataGet, POST: cdataPost } = await import("../cdata/route");
    return req.method === "GET" ? cdataGet(req) : cdataPost(req);
  }
  if (subPath === "getrequest.aspx" || subPath === "ping") {
    return getRequestGet(req);
  }
  if (subPath === "devicecmd.aspx") {
    return deviceCmdPost(req);
  }

  // Handle alternate ADMS firmware table endpoints (e.g. table=ATTLOG / tablename=ATTLOG)
  const tableParam = (searchParams.get("table") || searchParams.get("tablename") || "").trim().toUpperCase();
  if (req.method === "POST" && tableParam === "ATTLOG") {
    const { POST: cdataPost } = await import("../cdata/route");
    return cdataPost(req);
  }

  if (subPath === "registry") {
    return plainText("RegistryCode=RENDESK01");
  }
  if (subPath === "push") {
    const sched = getAdmsScheduleState();
    return plainText(
      [
        "ServerVersion=3.0.1",
        "ServerName=RenDesk",
        "PushVersion=3.0.1",
        `ErrorDelay=${sched.errorDelay}`,
        `RequestDelay=${sched.delaySeconds}`,
        "Realtime=0",
        `TransTimes=${sched.transTimes}`,
        `TransInterval=${sched.transInterval}`,
      ].join("\n")
    );
  }

  return plainText("OK");
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ slug: string[] }> | { slug: string[] } }
) {
  return handleAdmsFallback(req, context);
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ slug: string[] }> | { slug: string[] } }
) {
  return handleAdmsFallback(req, context);
}
