// Made-up sessions, for the website, the screenshots and the first look.
export function demo(lang, at = Date.now(), n = 4) {
  const MIN = 60e3, tr = lang === 'tr', g = (id, name, state, left, room, agents, tokens, why = '') => ({ id, pid: 0, name, state, why, since: at, started: +id, agents, tokens, heat: Math.max(0, left / 60), coldAt: at + (left > 0 ? left : -5) * MIN, room, host: '' });
  return [
    g('1', tr ? 'Ödeme sayfası' : 'Checkout page', 'working', 59, 0.86, 3, 61000), g('2', tr ? 'Veri tabanı taşıma' : 'Database move', 'asking', 47, 0.58, 0, 168000, tr ? 'Komut çalıştırmak için izin' : 'Permission to run a command'),
    g('3', tr ? 'Test onarımı' : 'Fix the tests', 'done', 38, 0.72, 0, 112000), g('4', tr ? 'Eski rapor' : 'Old report', 'done', 0, 0.42, 0, 231000),
    g('5', tr ? 'Müşteri panosu tasarımı' : 'Customer dashboard design', 'working', 60, 0.9, 1, 40000), g('6', tr ? 'Yayın notları' : 'Release notes', 'done', 22, 0.64, 0, 88000),
  ].slice(0, n);
}
export const demoBill = (lang) => ({ list: (lang === 'tr' ? [['Ödeme sayfası', 214], ['Veri tabanı taşıma', 131], ['Test onarımı', 88], ['Eski rapor', 40]] : [['Checkout page', 214], ['Database move', 131], ['Fix the tests', 88], ['Old report', 40]]).map(([name, calls]) => ({ name, calls })), cold: 2, again: 443000 });
