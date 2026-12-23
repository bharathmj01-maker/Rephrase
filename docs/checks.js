// The same checks as the Windows app: British spelling, exact company names, and facts that changed.
const words = new Map();
for (const w of 'color favor flavor honor labor neighbor behavior harbor humor rumor'.split(' '))
  for (const end of ['', 's', 'ed', 'ing', 'ful', 'able', 'hood', 'ite', 'ites']) words.set(w + end, w.slice(0, -2) + 'our' + end);
for (const w of 'apolog organ real recogn custom final author priorit minim maxim summar util standard special personal categor synchron initial normal optim emphas'.split(' '))
  for (const end of ['e', 'es', 'ed', 'ing', 'ation', 'ations', 'er']) words.set(w + 'iz' + end, w + 'is' + end);
for (const pair of ('center:centre centers:centres centered:centred canceled:cancelled canceling:cancelling traveled:travelled traveling:travelling traveler:traveller ' +
  'labeled:labelled labeling:labelling gray:grey defense:defence offense:offence catalog:catalogue catalogs:catalogues fulfill:fulfil fulfills:fulfils fulfillment:fulfilment ' +
  'enroll:enrol enrollment:enrolment analyze:analyse analyzed:analysed analyzing:analysing analyzes:analyses theater:theatre liter:litre liters:litres ' +
  'kilometer:kilometre kilometers:kilometres centimeter:centimetre centimeters:centimetres millimeter:millimetre millimeters:millimetres ' +
  'jewelry:jewellery aluminum:aluminium mom:mum skillful:skilful').split(' ')) words.set(...pair.split(':'));

export const british = text => text.replace(/\S*(?::\/\/|www\.|@)\S*|[\w-]*\d[\w-]*|[A-Za-z]+/g, m => {
  const uk = words.get(m.toLowerCase());
  if (!uk) return m;
  if (m.length > 1 && m === m.toUpperCase()) return uk.toUpperCase();
  return m[0] === m[0].toUpperCase() ? uk[0].toUpperCase() + uk.slice(1) : uk; });

export const names = (text, terms) => terms.reduce((t, term) =>
  t.replace(new RegExp(`(?<![\\w./@-])${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w/@-])`, 'gi'), () => term), text);

const currencies = [['£', /£|\bGBP\b|\bpounds?\b|\bquid\b/i, /£|\bGBP\b|\bpounds?\b/i], ['$', /\$|\bUSD\b|\bdollars?\b|\bbucks?\b/i, /\$|\bUSD\b|\bdollars?\b/i], ['€', /€|\bEUR\b|\beuros?\b/i, /€|\bEUR\b|\beuros?\b/i],
  ['dirhams', /\bAED\b|\bdirhams?\b|\bdhs?\b|\d(?:AED|dhs?)\b|\bAED\d/i, /\bAED\b|\bdirhams?\b|\bdhs?\b/i], ['riyals', /\bSAR\b|\briy?als?\b|\bSR\b|\d(?:SAR|SR)\b|\bSAR\d/i, /\bSAR\b|\briy?als?\b|\bSR\b/i]];

/** The model sometimes puts £ in front of a plain amount. A sign that nobody typed is taken out. */
export const currency = (before, after) => currencies.slice(0, 3).reduce((t, [sign, typed]) => typed.test(before) ? t : t.replaceAll(new RegExp(`\\${sign}\\s?(?=\\d)`, 'g'), ''), after);

const facts = /(?<![A-Za-z])(?:AED|SAR|UAE|KSA)(?![A-Za-z])|https?:\/\/\S+|www\.\S+|[\w.+-]+@[\w-]+\.[\w.-]+|(?=[\w-]*\d)(?=[\w-]*[A-Za-z])[A-Za-z0-9][\w-]{4,}|\d+(?:[.,:/]\d+)*/gi;
const keep = /\b(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day|noon|midnight)\b/gi, promises = /\b(?:refund|replacement|discount|guarantee|voucher)/gi;
const find = s => (s.match(facts) ?? []).map(f => f.replace(/[.,!?);:]+$/, ''));
const numbers = 'zero one two three four five six seven eight nine ten eleven twelve'.split(' ');
const spelt = (f, text) => /^\d+$/.test(f) && +f < 13 && new RegExp(`\\b${numbers[+f]}\\b`, 'i').test(text);
const only = (a, b) => [...new Map(a.map(f => [f.toLowerCase(), f])).values()].filter(f => !b.some(x => x.toLowerCase() === f.toLowerCase()));
const fresh = (pattern, from, notIn) => [...new Set((from.match(pattern) ?? []).map(w => w.toLowerCase()))].filter(w => !notIn.toLowerCase().includes(w));

/** Policy notes from the team guide for the words being typed. Only the agent sees them: they never reach the AI. */
export function reminders(text, list) {
  const has = p => p && new RegExp(p, 'i').test(text);
  return !list?.items || has(list.skip) ? [] : list.items.filter(i => has(i.pattern)).slice(0, 2).map(i => i.message);
}

export function compare(before, after) {
  const a = find(before), b = find(after);
  return {
    missing: [...only(a, b).filter(f => !spelt(f, after)), ...fresh(keep, before, after), ...currencies.filter(c => c[1].test(before) && !c[1].test(after)).map(c => c[0])]
      .filter((f, i, all) => !(f === 'dirhams' && all.some(x => /^aed$/i.test(x))) && !(f === 'riyals' && all.some(x => /^sar$/i.test(x)))),
    added: [...only(b, a).filter(f => !spelt(f, before)), ...fresh(promises, after, before), ...currencies.filter(c => c[2].test(after) && !c[1].test(before)).map(c => c[0])]
      .filter((f, i, all) => !(f === 'dirhams' && all.some(x => /^aed$/i.test(x))) && !(f === 'riyals' && all.some(x => /^sar$/i.test(x)))) };
}
