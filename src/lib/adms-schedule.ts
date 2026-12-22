export type AdmsScheduleMode =
  | "peak_morning"
  | "hourly_day"
  | "peak_evening"
  | "hourly_evening"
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
 * - 09:30 - 10:30 IST: every 5 mins (12 slots)
 * - 10:30 - 17:30 IST: every 60 mins (7 slots)
 * - 17:30 - 18:30 IST: every 5 mins (12 slots)
 * - 18:30 - 21:30 IST: every 60 mins (3 slots)
 * - 21:30 - 09:30 IST: sleep / off (0 syncs)
 */
export function getAdmsScheduleState(now: Date = new Date()): AdmsScheduleState {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  const dateStr = ist.toISOString().slice(0, 10);
  const hh = ist.getUTCHours();
  const mm = ist.getUTCMinutes();
  const ss = ist.getUTCSeconds();
  const mins = hh * 60 + mm;
  const istTimeStr = `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
  const transTimes = "09:30;10:30;17:30;18:30";

  if (mins >= 570 && mins < 630) {
    // 09:30 AM - 10:30 AM (every 5 mins)
    const slot = Math.floor((mins - 570) / 5);
    return {
      dateStr,
      istTimeStr,
      minutesSinceMidnight: mins,
      mode: "peak_morning",
      isActive: true,
      delaySeconds: 300,
      errorDelay: 300,
      transInterval: 5,
      transTimes,
      slotKey: `${dateStr}:peakM:${slot}`,
      ttlSeconds: 360,
    };
  }

  if (mins >= 630 && mins < 1050) {
    // 10:30 AM - 05:30 PM (every 60 mins)
    const slot = Math.floor((mins - 630) / 60);
    return {
      dateStr,
      istTimeStr,
      minutesSinceMidnight: mins,
      mode: "hourly_day",
      isActive: true,
      delaySeconds: 3600,
      errorDelay: 600,
      transInterval: 60,
      transTimes,
      slotKey: `${dateStr}:hourD:${slot}`,
      ttlSeconds: 3720,
    };
  }

  if (mins >= 1050 && mins < 1110) {
    // 05:30 PM - 06:30 PM (every 5 mins)
    const slot = Math.floor((mins - 1050) / 5);
    return {
      dateStr,
      istTimeStr,
      minutesSinceMidnight: mins,
      mode: "peak_evening",
      isActive: true,
      delaySeconds: 300,
      errorDelay: 300,
      transInterval: 5,
      transTimes,
      slotKey: `${dateStr}:peakE:${slot}`,
      ttlSeconds: 360,
    };
  }

  if (mins >= 1110 && mins < 1290) {
    // 06:30 PM - 09:30 PM (every 60 mins)
    const slot = Math.floor((mins - 1110) / 60);
    return {
      dateStr,
      istTimeStr,
      minutesSinceMidnight: mins,
      mode: "hourly_evening",
      isActive: true,
      delaySeconds: 3600,
      errorDelay: 600,
      transInterval: 60,
      transTimes,
      slotKey: `${dateStr}:hourE:${slot}`,
      ttlSeconds: 3720,
    };
  }

  // 09:30 PM - 09:30 AM IST: sleep until next 09:30 AM IST
  const minsUntil0930 = mins >= 1290 ? 1440 - mins + 570 : 570 - mins;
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
