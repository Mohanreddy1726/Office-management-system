import { NextRequest, NextResponse } from "next/server";
import { connectToDatabase } from "@/lib/db";
import { touchAdmsDeviceHeartbeat } from "@/lib/biometric-sync";
import { GET as cdataGet, POST as cdataPost } from "../cdata/route";
import { GET as getRequestGet } from "../getrequest/route";
import { POST as deviceCmdPost } from "../devicecmd/route";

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
  const sn = (searchParams.get("SN") || "DEV-01").trim();

  if (subPath === "cdata.aspx" || subPath === "querydata" || subPath === "querydata.aspx") {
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
    return cdataPost(req);
  }

  try {
    const url = new URL(req.url);
    const bodySample = req.method === "POST" ? (await req.clone().text().catch(() => "")).slice(0, 80) : "";
    const conn = await connectToDatabase();
    if (conn) {
      await touchAdmsDeviceHeartbeat(sn, null, `FALLBACK ${req.method} ${url.pathname}${url.search} body=${bodySample}`);
    }
  } catch (err) {
    console.error(`[ADMS /iclock/${subPath} error]`, err);
  }

  if (subPath === "registry") {
    return plainText("RegistryCode=RENDESK01");
  }
  if (subPath === "push") {
    return plainText(
      [
        "ServerVersion=3.0.1",
        "ServerName=RenDesk",
        "PushVersion=3.0.1",
        "ErrorDelay=30",
        "RequestDelay=10",
        "Realtime=1",
        "TransTimes=00:00;14:05",
        "TransInterval=1",
      ].join("\n")
    );
  }

  console.log(`[ADMS unhandled path] ${req.method} /iclock/${subPath}?${searchParams.toString()}`);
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
