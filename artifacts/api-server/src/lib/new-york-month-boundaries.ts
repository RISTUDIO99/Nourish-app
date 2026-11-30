const newYorkParts = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

function newYorkMidnight(year: number, zeroBasedMonth: number, day: number): Date {
  const wallClockAsUtc = Date.UTC(year, zeroBasedMonth, day);
  let candidate = wallClockAsUtc;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const values = Object.fromEntries(
      newYorkParts.formatToParts(new Date(candidate))
        .filter((part) => part.type !== "literal")
        .map((part) => [part.type, Number(part.value)]),
    );
    const observedWallClockAsUtc = Date.UTC(
      values.year,
      values.month - 1,
      values.day,
      values.hour,
      values.minute,
      values.second,
    );
    const correction = wallClockAsUtc - observedWallClockAsUtc;
    if (correction === 0) return new Date(candidate);
    candidate += correction;
  }
  throw new Error("Could not resolve a New York monthly boundary.");
}

export function newYorkMonthBoundaries(month: string): { startsAt: Date; endsAt: Date } | null {
  if (!/^2027-(0[1-9]|1[0-2])$/.test(month)) return null;
  const monthIndex = Number(month.slice(-2)) - 1;
  return {
    startsAt: newYorkMidnight(2027, monthIndex, 1),
    endsAt: newYorkMidnight(2027, monthIndex + 1, 1),
  };
}

export function matchesExactNewYorkMonthInterval(
  month: string,
  startsAt: Date,
  endsAt: Date,
): boolean {
  const boundaries = newYorkMonthBoundaries(month);
  return Boolean(
    boundaries &&
    startsAt.getTime() === boundaries.startsAt.getTime() &&
    endsAt.getTime() === boundaries.endsAt.getTime(),
  );
}