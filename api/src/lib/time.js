// Dates et heures à l'heure du Japon (l'app vise les hôtels japonais).
// Le serveur Azure tourne en UTC : sans ça, « aujourd'hui » changerait à 9 h du matin au Japon.
const TZ = 'Asia/Tokyo';
const fmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

// { date: 'AAAA-MM-JJ', min: minutes depuis minuit } pour un instant donné.
export function local(at = Date.now()) {
  const p = Object.fromEntries(fmt.formatToParts(at).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, min: Number(p.hour) * 60 + Number(p.minute) };
}

// Aujourd'hui et demain : les deux seuls jours que l'on peut réserver.
export function bookableDays(at = Date.now()) {
  return [local(at).date, local(at + 864e5).date];
}

// '15:30' → 930, et l'inverse. Renvoie null si l'heure est invalide. '24:00' est accepté comme fin de journée.
export function toMin(hhmm) {
  const m = /^(\d{2}):(\d{2})$/.exec(String(hhmm || ''));
  if (!m) return null;
  const v = Number(m[1]) * 60 + Number(m[2]);
  return Number(m[2]) < 60 && v <= 1440 ? v : null;
}

export const toHHMM = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
