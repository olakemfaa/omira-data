import { DateTime } from 'luxon'

type Mark = { day: string; title: string; category: 'holidays' | 'birthdays' }
const lunar = new Intl.DateTimeFormat('en-US-u-ca-islamic-umalqura', { month: 'numeric', day: 'numeric', timeZone: 'UTC' })
const eid: Record<string, string> = {
  '10/1': 'Eid al-Fitr',
  '10/2': 'Eid al-Fitr',
  '12/10': 'Eid al-Adha',
  '12/11': 'Eid al-Adha',
  '3/12': 'Eid al-Mawlid'
}
// Published dates replace lunar estimates for the entire year. Nigeria's Ministry of Interior announces these annually.
const confirmed: Record<number, Record<string, string>> = {
  2026: { '03-19': 'Eid al-Fitr', '03-20': 'Eid al-Fitr', '05-27': 'Eid al-Adha', '05-28': 'Eid al-Adha', '08-25': 'Eid al-Mawlid' }
}
function easter(y: number) {
  const floor = Math.floor,
    a = y % 19,
    b = floor(y / 100),
    c = y % 100,
    d = floor(b / 4),
    e = b % 4,
    f = floor((b + 8) / 25),
    g = floor((b - f + 1) / 3),
    h = (19 * a + b - d - g + 15) % 30,
    i = floor(c / 4),
    k = c % 4,
    l = (32 + 2 * e + 2 * i - h - k) % 7,
    m = floor((a + 11 * h + 22 * l) / 451),
    n = h + l - 7 * m + 114
  return DateTime.utc(y, floor(n / 31), (n % 31) + 1)
}
export function observances(first: DateTime, holidays: boolean, staff: { name: string; md: string }[]) {
  const marks: Mark[] = [],
    start = DateTime.utc(first.year, first.month, first.day),
    end = start.plus({ days: 42 })
  function add(d: DateTime, title: string, category: Mark['category'] = 'holidays') {
    if (d >= start && d < end) marks.push({ day: d.toISODate()!, title, category })
  }
  if (holidays)
    for (let y = start.year; y <= end.year + Number(end.month === 12); y++) {
      const date = (m: number, d: number) => DateTime.utc(y, m, d)
      function nth(m: number, w: number, n: number) {
        const first = date(m, 1)
        return first.plus({ days: ((w - first.weekday + 7) % 7) + 7 * (n - 1) })
      }
      function fixed(m: number, d: number, name: string, us: boolean, ng: boolean) {
        const day = date(m, d)
        add(day, name + ' · ' + (us && ng ? 'US & Nigeria' : us ? 'US' : 'Nigeria'))
        if (day.weekday >= 6) {
          if (us) add(day.plus({ days: day.weekday === 6 ? -1 : 1 }), name + ' (observed) · US')
          if (ng)
            add(day.plus({ days: m === 12 ? 2 : 8 - day.weekday }), name + ' (observed) · Nigeria' + (y === 2026 ? '' : ' · tentative'))
        }
      }
      fixed(1, 1, 'New Year’s Day', true, true)
      add(nth(1, 1, 3), 'Martin Luther King Jr. Day · US')
      add(date(2, 14), 'Valentine’s Day')
      add(nth(2, 1, 3), 'Presidents Day · US')
      add(date(3, 8), 'International Women’s Day')
      const sunday = easter(y)
      add(sunday.minus({ days: 2 }), 'Good Friday · Nigeria')
      add(sunday, 'Easter Sunday')
      add(sunday.plus({ days: 1 }), 'Easter Monday · Nigeria')
      fixed(5, 1, 'Workers’ Day', false, true)
      add(nth(5, 7, 2), 'Mother’s Day · US')
      add(date(5, 27), 'Children’s Day · Nigeria')
      add(date(5, 31).minus({ days: date(5, 31).weekday - 1 }), 'Memorial Day · US')
      fixed(6, 12, 'Democracy Day', false, true)
      fixed(6, 19, 'Juneteenth', true, false)
      add(nth(6, 7, 3), 'Father’s Day')
      fixed(7, 4, 'Independence Day', true, false)
      add(nth(9, 1, 1), 'Labor Day · US')
      fixed(10, 1, 'Independence Day', false, true)
      add(nth(10, 1, 2), 'Columbus Day / Indigenous Peoples’ Day · US')
      add(date(10, 31), 'Halloween')
      fixed(11, 11, 'Veterans Day', true, false)
      add(nth(11, 4, 4), 'Thanksgiving · US')
      add(date(12, 24), 'Christmas Eve')
      fixed(12, 25, 'Christmas Day', true, true)
      fixed(12, 26, 'Boxing Day', false, true)
      add(date(12, 31), 'New Year’s Eve')
    }
  for (let d = start; d < end; d = d.plus({ days: 1 })) {
    const md = d.toISODate()!.slice(5)
    if (holidays) {
      const known = confirmed[d.year],
        festival = known ? known[md] : eid[lunar.format(d.toJSDate())]
      if (festival) add(d, festival + ' · Nigeria' + (known ? '' : ' · tentative'))
    }
    for (const person of staff)
      if (person.md === md || (person.md === '02-29' && md === '02-28' && !d.isInLeapYear)) add(d, person.name + '’s birthday', 'birthdays')
  }
  return marks.map(({ day, title, category }, i) => ({
    id: category + '-' + day + '-' + i,
    title,
    category,
    allDay: true,
    color: category === 'holidays' ? '#168b75' : '#c35194',
    starts: DateTime.fromISO(day, { zone: first.zone }).toUTC().toISO()
  }))
}
