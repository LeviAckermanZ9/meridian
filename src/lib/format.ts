const utc = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC",
  day: "2-digit",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

const ist = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Kolkata",
  day: "2-digit",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

const utcClock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "UTC",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

const istClock = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Kolkata",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

export function formatUtc(ms: number): string {
  return `${utc.format(new Date(ms))} UTC`;
}

export function formatIst(ms: number): string {
  return `${ist.format(new Date(ms))} IST`;
}

export function clockUtc(ms: number): string {
  return utcClock.format(new Date(ms));
}

export function clockIst(ms: number): string {
  return istClock.format(new Date(ms));
}

export function formatMiss(km: number): string {
  if (km >= 100) return km.toFixed(0);
  if (km >= 10) return km.toFixed(1);
  return km.toFixed(2);
}

export function formatPc(pc: number): string {
  if (pc <= 0 || pc < 1e-8) return "negligible";
  if (pc >= 0.01) return pc.toFixed(3);
  return pc.toExponential(1);
}

export function formatSignedKm(km: number): string {
  const sign = km > 0 ? "+" : "";
  return `${sign}${formatMiss(Math.abs(km))}`;
}

export function formatDuration(sec: number): string {
  const minutes = Math.floor(sec / 60);
  const seconds = Math.round(sec % 60);
  return `${minutes}m ${seconds.toString().padStart(2, "0")}s`;
}
