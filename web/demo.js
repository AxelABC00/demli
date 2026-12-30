// Made-up sessions, for the website, the screenshots and the first look.
export function demo(lang, at = Date.now(), n = 4) {
  const MIN = 60e3, tr = lang === 'tr', g = (id, name, state, left, room, agents, tokens, why = '', tool = '', ran = 0) => ({ id, pid: 0, name, state, why, since: at, started: +id, agents, tokens, heat: Math.max(0, left / 60), coldAt: at + (left > 0 ? left : -5) * MIN, room, host: '', tool, toolAt: at - ran * MIN });
  return [
    g('1', tr ? 'Ödeme sayfası' : 'Checkout page', 'working', 59, 0.86, 3, 61000, '', 'help', 4), g('2', tr ? 'Veri tabanı taşıma' : 'Database move', 'asking', 47, 0.58, 0, 168000, tr ? 'Komut çalıştırmak için izin' : 'Permission to run a command'),
    g('3', tr ? 'Test onarımı' : 'Fix the tests', 'done', 38, 0.72, 0, 112000), g('4', tr ? 'Eski rapor' : 'Old report', 'done', 0, 0.42, 0, 231000),
    g('5', tr ? 'Müşteri panosu tasarımı' : 'Customer dashboard design', 'working', 60, 0.9, 0, 40000, '', 'run', 3), g('6', tr ? 'Yayın notları' : 'Release notes', 'done', 22, 0.64, 0, 88000),
  ].slice(0, n);
}
export const demoBill = (lang) => ({ list: (lang === 'tr' ? [['Ödeme sayfası', 214, 61], ['Veri tabanı taşıma', 131, 0], ['Test onarımı', 88, 12], ['Eski rapor', 40, 0]] : [['Checkout page', 214, 61], ['Database move', 131, 0], ['Fix the tests', 88, 12], ['Old report', 40, 0]]).map(([name, calls, side]) => ({ name, calls, side })), calls: 473, side: 73, cold: 2, again: 443000, compact: 1 });
/** The week before the made-up day, today first, in the shape `ledger` gives. */
export const demoWeek = (at = Date.now()) => [[4, 473, 73, 2], [6, 612, 140, 3], [3, 208, 0, 0], [0, 0, 0, 0], [1, 57, 9, 1], [5, 391, 66, 0], [7, 804, 212, 4]].map(([glasses, calls, side, cold], i) => ({ day: new Date(at).setHours(-24 * i, 0, 0, 0), glasses, calls, side, cold, compact: 0 }));
