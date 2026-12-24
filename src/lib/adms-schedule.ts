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
