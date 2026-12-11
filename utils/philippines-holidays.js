const HOLIDAY_CALENDAR_URL =
  "https://calendar.google.com/calendar/ical/en.philippines%23holiday%40group.v.calendar.google.com/public/basic.ics";

let cachedHolidays = null;
let cacheExpiresAt = 0;

function unfoldIcs(lines) {
  return lines.reduce((unfolded, line) => {
    if (/^[ \t]/.test(line) && unfolded.length) {
      unfolded[unfolded.length - 1] += line.slice(1);
    } else {
      unfolded.push(line);
    }
    return unfolded;
  }, []);
}

function parseIcsDate(value) {
  const match = /^(\d{4})(\d{2})(\d{2})/.exec(value);
  if (!match) return null;
  return `${match[1]}-${match[2]}-${match[3]}`;
}

function parseHolidayIcs(ics) {
  const holidays = [];
  const lines = unfoldIcs(String(ics).replace(/\r\n/g, "\n").split("\n"));
  let event = null;

  lines.forEach((line) => {
    if (line === "BEGIN:VEVENT") {
      event = {};
      return;
    }
    if (line === "END:VEVENT") {
      if (event?.date && event?.name) {
        holidays.push({ date: event.date, name: event.name });
      }
      event = null;
      return;
    }
    if (!event) return;

    const separator = line.indexOf(":");
    if (separator < 0) return;
    const key = line.slice(0, separator).split(";")[0];
    const value = line.slice(separator + 1);
    if (key === "DTSTART") event.date = parseIcsDate(value);
    if (key === "SUMMARY") event.name = value.replace(/\\,/g, ",").replace(/\\n/g, " ");
  });

  return holidays.sort((left, right) => left.date.localeCompare(right.date));
}

async function getPhilippinesHolidays(fetchImpl = globalThis.fetch) {
  if (!fetchImpl) throw new Error("Holiday calendar requests are unavailable.");
  if (cachedHolidays && Date.now() < cacheExpiresAt) return cachedHolidays;

  const response = await fetchImpl(HOLIDAY_CALENDAR_URL, {
    headers: { Accept: "text/calendar" },
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) {
    throw new Error(`Google holiday calendar returned HTTP ${response.status}.`);
  }

  cachedHolidays = parseHolidayIcs(await response.text());
  cacheExpiresAt = Date.now() + 24 * 60 * 60 * 1000;
  return cachedHolidays;
}

function clearHolidayCache() {
  cachedHolidays = null;
  cacheExpiresAt = 0;
}

module.exports = {
  getPhilippinesHolidays,
  parseHolidayIcs,
  clearHolidayCache
};
