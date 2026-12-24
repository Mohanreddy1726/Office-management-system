// Cloudflare Worker ("zk") — Scheduled ADMS Relay for RenDesk
// Schedule (IST / Asia/Kolkata):
// - 09:30 AM - 10:30 AM: every 10 mins  (Delay=600)
// - 10:30 AM - 05:30 PM: every 120 mins (Delay=7200)
// - 05:30 PM - 06:30 PM: every 10 mins  (Delay=600)
// - 06:30 PM - 09:30 PM: idle wait until 21:30
// - 09:30 PM - 10:00 PM: fetch once at 9:30 PM, then sleep until 09:30 AM
// - 10:00 PM - 09:30 AM: overnight sleep (0 Vercel requests)
//
// Optional KV binding: bind a Workers KV namespace named ADMS_STATE for global
// slot tracking across all Cloudflare PoPs. Falls back to caches.default cleanly.

const DEFAULT_UPSTREAM = "https://YOUR-NEW-VERCEL-URL.vercel.app";
const IST_OFFSET_MS = 19_800_000;

function plainText(body, status = 200) {
  return new Response(body, {
    status,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

function getIstSchedule(now = new Date()) {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  const dateStr = ist.toISOString().slice(0, 10);
  const hh = ist.getUTCHours();
  const mm = ist.getUTCMinutes();
  const ss = ist.getUTCSeconds();
  const mins = hh * 60 + mm;
  const transTimes = "09:30;10:30;12:30;14:30;16:30;17:30;21:30";

  if (mins >= 570 && mins < 630) {
    const slot = Math.floor((mins - 570) / 10);
    return {
      dateStr,
      mode: "peak_morning",
      isActive: true,
      delaySeconds: 600,
      errorDelay: 600,
      transInterval: 10,
      transTimes,
      slotKey: `${dateStr}:peakM:${slot}`,
      ttlSeconds: 660,
    };
  }
  if (mins >= 630 && mins < 1050) {
    const slot = Math.floor((mins - 630) / 120);
    return {
      dateStr,
      mode: "midday_2h",
      isActive: true,
      delaySeconds: 7200,
      errorDelay: 600,
      transInterval: 120,
      transTimes,
      slotKey: `${dateStr}:midday2h:${slot}`,
      ttlSeconds: 7320,
    };
  }
  if (mins >= 1050 && mins < 1110) {
    const slot = Math.floor((mins - 1050) / 10);
    return {
      dateStr,
      mode: "peak_evening",
      isActive: true,
      delaySeconds: 600,
      errorDelay: 600,
      transInterval: 10,
      transTimes,
      slotKey: `${dateStr}:peakE:${slot}`,
      ttlSeconds: 660,
    };
  }
  if (mins >= 1110 && mins < 1290) {
    const secsUntil2130 = Math.max(60, (1290 - mins) * 60 - ss);
    return {
      dateStr,
      mode: "wait_night_final",
      isActive: false,
      delaySeconds: secsUntil2130,
      errorDelay: 600,
      transInterval: 0,
      transTimes,
      slotKey: `${dateStr}:waitNight`,
      ttlSeconds: 10800,
    };
  }
  if (mins >= 1290 && mins < 1320) {
    const secsUntil0930 = Math.max(300, Math.min(43200, (1440 - mins + 570) * 60 - ss));
    return {
      dateStr,
      mode: "night_final",
      isActive: true,
      delaySeconds: secsUntil0930,
      errorDelay: 600,
      transInterval: 0,
      transTimes,
      slotKey: `${dateStr}:nightFinal`,
      ttlSeconds: 3600,
    };
  }

  const minsUntil0930 = mins >= 1320 ? 1440 - mins + 570 : 570 - mins;
  const secsUntil0930 = Math.max(300, Math.min(43200, minsUntil0930 * 60 - ss));
  return {
    dateStr,
    mode: "sleep",
    isActive: false,
    delaySeconds: secsUntil0930,
    errorDelay: 3600,
    transInterval: 0,
    transTimes,
    slotKey: `${dateStr}:sleep`,
    ttlSeconds: 43200,
  };
}

async function readState(env, key) {
  try {
    if (env?.ADMS_STATE) {
      return await env.ADMS_STATE.get(key);
    }
    const cache = caches.default;
    const hit = await cache.match(new Request(`https://adms-state.internal/${encodeURIComponent(key)}`));
    return hit ? await hit.text() : null;
  } catch {
    return null;
  }
}

async function writeState(env, key, value, ttlSeconds) {
  try {
    if (env?.ADMS_STATE) {
      await env.ADMS_STATE.put(key, String(value), {
        expirationTtl: Math.max(60, ttlSeconds),
      });
      return;
    }
    const cache = caches.default;
    await cache.put(
      new Request(`https://adms-state.internal/${encodeURIComponent(key)}`),
      new Response(String(value), {
        headers: {
          "content-type": "text/plain",
          "cache-control": `public, max-age=${Math.max(60, ttlSeconds)}`,
        },
      })
    );
  } catch {
    // Non-fatal
  }
}

async function sha256HexFromText(text) {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export default {
  async fetch(request, env) {
    const upstreamBase = (env?.UPSTREAM || DEFAULT_UPSTREAM).replace(/\/+$/, "");
    const incomingUrl = new URL(request.url);
    const path = incomingUrl.pathname.toLowerCase();
    const sn = (incomingUrl.searchParams.get("SN") || "DEV-01").trim();

    if (path === "/") {
      const s = getIstSchedule();
      return plainText(`RenDesk Scheduled ADMS Relay Active (${s.mode}, delay=${s.delaySeconds}s)`);
    }

    if (!path.startsWith("/iclock/")) {
      return plainText("Not Found", 404);
    }

    const sched = getIstSchedule();

    // 1. Edge-only endpoints (0% Vercel CPU)
    if (
      path === "/iclock/ping" ||
      path === "/iclock/devicecmd" ||
      path === "/iclock/devicecmd.aspx"
    ) {
      return plainText("OK");
    }

    if (path === "/iclock/registry") {
      return plainText("RegistryCode=RENDESK01");
    }

    if (path === "/iclock/push") {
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

    // 2. Scheduled command dispatcher (0% Vercel CPU for all polls)
    if (path === "/iclock/getrequest" || path === "/iclock/getrequest.aspx") {
      // Run active slot DATA QUERY ATTLOG first so schedule boundary transitions never skip a fetch
      if (sched.isActive) {
        const slotDone = await readState(env, `slot:${sn}:${sched.slotKey}`);
        if (!slotDone) {
          await writeState(env, `slot:${sn}:${sched.slotKey}`, "1", sched.ttlSeconds);
          const cmdId = String((Math.floor(Date.now() / 1000) % 80000) + 10000);
          return plainText(
            `C:${cmdId}:DATA QUERY ATTLOG StartTime=${sched.dateStr} 00:00:00\tEndTime=${sched.dateStr} 23:59:59`
          );
        }
      }

      const lastMode = await readState(env, `mode:${sn}`);
      if (lastMode !== sched.mode) {
        await writeState(env, `mode:${sn}`, sched.mode, 43200);
        if (!sched.isActive) {
          await writeState(env, `slot:${sn}:${sched.slotKey}`, "1", sched.ttlSeconds);
        }
        const cmdId = String((Math.floor(Date.now() / 1000) % 80000) + 10000);
        return plainText(
          `C:${cmdId}:SET OPTION Delay=${sched.delaySeconds}\tErrorDelay=${sched.errorDelay}\tTransInterval=${sched.transInterval}\tRealtime=0`
        );
      }

      return plainText("OK");
    }

    // 3. Initial GET /iclock/cdata handshake (cached for 12h per device at edge)
    const isCdataGet =
      request.method === "GET" &&
      (path === "/iclock/cdata" ||
        path === "/iclock/cdata.aspx" ||
        path === "/iclock/querydata" ||
        path === "/iclock/querydata.aspx");

    if (isCdataGet) {
      const cachedStamp = await readState(env, `stamp:${sn}`);
      if (cachedStamp) {
        return plainText(
          [
            `GET OPTION FROM: ${sn}`,
            `ATTLOGStamp=${cachedStamp}`,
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
          ].join("\r\n")
        );
      }
    }

    // 4. Filter POST telemetry & night window before forwarding to Vercel
    let bodyBuf = null;
    let payloadHash = null;
    if (request.method !== "GET" && request.method !== "HEAD") {
      if (!sched.isActive) {
        // 09:30 PM - 09:30 AM IST: ADMS off (0 Vercel requests)
        return plainText("OK: 0");
      }

      bodyBuf = await request.arrayBuffer();
      const table = (
        incomingUrl.searchParams.get("table") ||
        incomingUrl.searchParams.get("tablename") ||
        ""
      )
        .trim()
        .toUpperCase();
      const bodyText = new TextDecoder().decode(bodyBuf).trim();

      if ((table && table !== "ATTLOG") || bodyText.length === 0) {
        return plainText("OK");
      }

      // Skip waking Vercel if sorted unique ATTLOG lines match the last synced batch today
      const canonicalLines = Array.from(
        new Set(
          bodyText
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter(Boolean)
        )
      )
        .sort()
        .join("\n");
      payloadHash = await sha256HexFromText(canonicalLines);
      const lastHash = await readState(env, `hash:${sn}:${sched.dateStr}`);
      if (lastHash === payloadHash) {
        return plainText("OK: 0");
      }
    }

    const isCdataPath =
      path === "/iclock/cdata" ||
      path === "/iclock/cdata.aspx" ||
      path === "/iclock/querydata" ||
      path === "/iclock/querydata.aspx" ||
      (request.method === "POST" &&
        (
          incomingUrl.searchParams.get("table") ||
          incomingUrl.searchParams.get("tablename") ||
          ""
        )
          .trim()
          .toUpperCase() === "ATTLOG");

    if (!isCdataPath) {
      return plainText("OK");
    }

    const targetUrl = `${upstreamBase}${incomingUrl.pathname}${incomingUrl.search}`;
    const headers = new Headers();
    const contentType = request.headers.get("content-type");
    if (contentType) headers.set("content-type", contentType);

    const init = {
      method: request.method,
      headers,
      redirect: "follow",
    };
    if (bodyBuf !== null) {
      init.body = bodyBuf;
    }

    const upstreamRes = await fetch(targetUrl, init);
    const resBody = await upstreamRes.arrayBuffer();

    if (upstreamRes.ok && payloadHash) {
      await writeState(env, `hash:${sn}:${sched.dateStr}`, payloadHash, 43200);
    }
    if (upstreamRes.ok && isCdataGet) {
      const resText = new TextDecoder().decode(resBody);
      const stampMatch = resText.match(/ATTLOGStamp=([^\r\n]+)/);
      if (stampMatch?.[1]) {
        await writeState(env, `stamp:${sn}`, stampMatch[1].trim(), 43200);
      }
    }

    return new Response(resBody, {
      status: upstreamRes.status,
      headers: {
        "content-type": upstreamRes.headers.get("content-type") || "text/plain; charset=utf-8",
        "cache-control": "no-store",
      },
    });
  },
};
