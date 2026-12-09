function getClinicDate(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Manila",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function getClinicMonth(date = new Date()) {
  return getClinicDate(date).slice(0, 7);
}

module.exports = { getClinicDate, getClinicMonth };
