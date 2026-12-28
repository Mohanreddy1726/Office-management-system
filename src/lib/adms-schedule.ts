export type AdmsScheduleMode =
  | "peak_morning"
  | "midday_2h"
  | "peak_evening"
  | "wait_night_final"
  | "night_final"
  | "sleep";

export interface AdmsScheduleState {
  dateStr: string;
  istTimeStr: string;
  minutesSinceMidnight: number;
  mode: AdmsScheduleMode;
  isActive: boolean;
  delaySeconds: number;
  errorDelay: number;
  transInterval: number;
  transTimes: string;
  slotKey: string;
  ttlSeconds: number;
}

const IST_OFFSET_MS = 19_800_000; // UTC+05:30

/**
 * Computes the IST ADMS polling window & hardware interval settings:
 * - 09:30 - 10:30 IST: every 10 mins (6 slots)
 * - 10:30 - 17:30 IST: every 120 mins (4 slots: 10:30, 12:30, 14:30, 16:30)
 * - 17:30 - 18:30 IST: every 10 mins (6 slots)
 * - 18:30 - 21:30 IST: wait until 21:30 (0 syncs)
 * - 21:30 - 22:00 IST: fetch once at 9:30 PM (1 slot)
 * - 22:00 - 09:30 IST: overnight sleep (0 syncs)
 */
export function getAdmsScheduleState(now: Date = new Date()): AdmsScheduleState {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  const dateStr = ist.toISOString().slice(0, 10);
  const hh = ist.getUTCHours();
  const mm = ist.getUTCMinutes();
  const ss = ist.getUTCSeconds();
  const mins = hh * 60 + mm;
  const istTimeStr = `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
  const transTimes = "09:30;10:30;12:30;14:30;16:30;17:30;21:30";

  if (mins >= 570 && mins < 630) {
    // 09:30 AM - 10:30 AM (every 10 mins)
    const slot = Math.floor((mins - 570) / 10);
    return {
      dateStr,
      istTimeStr,
      minutesSinceMidnight: mins,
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
    // 10:30 AM - 05:30 PM (every 120 mins)
    const slot = Math.floor((mins - 630) / 120);
    return {
      dateStr,
      istTimeStr,
      minutesSinceMidnight: mins,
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
    // 05:30 PM - 06:30 PM (every 10 mins)
    const slot = Math.floor((mins - 1050) / 10);
    return {
      dateStr,
      istTimeStr,
      minutesSinceMidnight: mins,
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
    // 06:30 PM - 09:30 PM: wait silently for 9:30 PM final fetch
    const secsUntil2130 = Math.max(60, (1290 - mins) * 60 - ss);
    return {
      dateStr,
      istTimeStr,
      minutesSinceMidnight: mins,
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
    // 09:30 PM - 10:00 PM: single 9:30 PM fetch, then sleep until 09:30 AM next day
    const secsUntil0930 = Math.max(300, Math.min(43200, (1440 - mins + 570) * 60 - ss));
    return {
      dateStr,
      istTimeStr,
      minutesSinceMidnight: mins,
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

  // 10:00 PM - 09:30 AM IST: overnight sleep until 09:30 AM IST
  const minsUntil0930 = mins >= 1320 ? 1440 - mins + 570 : 570 - mins;
  const secsUntil0930 = Math.max(300, Math.min(43200, minsUntil0930 * 60 - ss));

  return {
    dateStr,
    istTimeStr,
    minutesSinceMidnight: mins,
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

// Daily IST ADMS fetch minutes: 09:30-10:20 (10m), 10:30-16:30 (120m), 17:30-18:20 (10m), 21:30 (once)
const DAILY_FETCH_MINUTES = [
  570, 580, 590, 600, 610, 620,
  630, 750, 870, 990,
  1050, 1060, 1070, 1080, 1090, 1100,
  1290,
] as const;

function formatIstMinutes12h(totalMins: number): string {
  const h24 = Math.floor(totalMins / 60) % 24;
  const m = totalMins % 60;
  const period = h24 >= 12 ? "pm" : "am";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${String(h12).padStart(2, "0")}:${String(m).padStart(2, "0")} ${period}`;
}

export interface NextAdmsFetchInfo {
  mode: AdmsScheduleMode;
  windowLabel: string;
  nextFetchTimeLabel: string;
  isTomorrow: boolean;
  remainingSeconds: number;
  countdownText: string;
}

/**
 * Pure client/server calculation of the next scheduled ADMS attendance fetch time in IST.
 * Zero network or database calls.
 */
export function getNextAdmsFetchInfo(now: Date = new Date()): NextAdmsFetchInfo {
  const sched = getAdmsScheduleState(now);
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  const hh = ist.getUTCHours();
  const mm = ist.getUTCMinutes();
  const ss = ist.getUTCSeconds();
  const nowSecOfDay = (hh * 60 + mm) * 60 + ss;

  let nextSlotMins: number | null = null;
  for (const slotMins of DAILY_FETCH_MINUTES) {
    if (slotMins * 60 > nowSecOfDay) {
      nextSlotMins = slotMins;
      break;
    }
  }

  const isTomorrow = nextSlotMins === null;
  const targetMins = nextSlotMins ?? DAILY_FETCH_MINUTES[0];
  const remainingSeconds = isTomorrow
    ? 86400 - nowSecOfDay + targetMins * 60
    : targetMins * 60 - nowSecOfDay;

  const h = Math.floor(remainingSeconds / 3600);
  const m = Math.floor((remainingSeconds % 3600) / 60);
  const s = remainingSeconds % 60;
  const countdownText =
    h > 0
      ? `${h}h ${String(m).padStart(2, "0")}m ${String(s).padStart(2, "0")}s`
      : `${String(m).padStart(2, "0")}m ${String(s).padStart(2, "0")}s`;

  const windowLabel =
    sched.mode === "peak_morning" || sched.mode === "peak_evening"
      ? "10m Peak"
      : sched.mode === "midday_2h"
      ? "2h Mid-Day"
      : sched.mode === "wait_night_final"
      ? "9:30 PM Catch"
      : "Overnight Sleep";

  const timeStr = formatIstMinutes12h(targetMins);
  const nextFetchTimeLabel = isTomorrow ? `Tomorrow ${timeStr}` : `${timeStr} IST`;

  return {
    mode: sched.mode,
    windowLabel,
    nextFetchTimeLabel,
    isTomorrow,
    remainingSeconds,
    countdownText,
  };
}
