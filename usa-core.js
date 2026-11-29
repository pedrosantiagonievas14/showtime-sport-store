// Shared by the storefront and the Apps Script confirmation service.
var UsaCore = (() => {
  const dayMs = 86400000;
  const defaults = Object.freeze({dollar: 1750, days: 30, version: 'initial'});
  const calendar = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Argentina/Buenos_Aires', year: 'numeric', month: '2-digit', day: '2-digit'
  });
  const monthDay = new Intl.DateTimeFormat('es-AR', {
    timeZone: 'UTC', month: 'long', day: 'numeric'
  });

  function fresh(stamp, now = new Date()) {
    const age = Number(new Date(now)) - Date.parse(stamp);
    return age >= 0 && age < dayMs;
  }

  // Perform both roundings on integer ratios. USD input and exchange rate are
  // stored to two decimals; rates of promotion can include basis points.
  function hundredths(value) {
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return null;
    const decimal = value.toString();
    if (!/^\d+(\.\d{1,2})?$/.test(decimal)) return null;
    const [whole, fraction = ''] = decimal.split('.');
    const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
    return Number.isSafeInteger(cents) ? cents : null;
  }

  function quote(record, settings, now = new Date()) {
    const unknown = {ars: null, effectiveUsd: null};
    if (!record || !fresh(record.verifiedAt, now)) return unknown;
    const listCents = hundredths(record.currentUsd);
    const dollarCents = hundredths(settings?.dollar);
    if (!listCents || !dollarCents) return unknown;
    let discount = 0;
    const promo = record.promotion;
    const time = Number(new Date(now));
    if (promo && typeof promo.code === 'string' && promo.code.trim() &&
        (!promo.startsAt || Date.parse(promo.startsAt) <= time) &&
        (!promo.endsAt || time < Date.parse(promo.endsAt))) {
      const pct = hundredths(promo.percent);
      if (pct && pct < 10000) discount = pct;
    }
    const cents = Math.round(listCents * (10000 - discount) / 10000);
    const numerator = (cents * 1085 + 7000000) * dollarCents;
    if (!Number.isSafeInteger(numerator)) return unknown;
    return {ars: Math.round(numerator / 10000000), effectiveUsd: cents / 100};
  }

  function arrival(settings, now = new Date()) {
    const days = settings.days;
    if (!Number.isSafeInteger(days) || days < 1) throw new Error('Plazo de entrega inválido');
    const parts = Object.fromEntries(calendar.formatToParts(new Date(now)).map(p => [p.type, p.value]));
    const date = new Date(Date.UTC(+parts.year, +parts.month - 1, +parts.day + days));
    return {iso: date.toISOString().slice(0, 10), label: monthDay.format(date), days};
  }

  function stamp(value) {
    const t = Date.parse(value);
    return Number.isFinite(t) ? t : -Infinity;
  }

  function mergeProducts(...lists) {
    const items = new Map();
    for (const list of lists) {
      for (const row of list) {
        const sku = String(row.sku || '').trim().toUpperCase();
        if (!sku) continue;
        const prior = items.get(sku);
        const product = !prior || stamp(row.verifiedAt) >= stamp(prior.verifiedAt) ? row : prior;
        const stock = !prior || stamp(row.stockVerifiedAt) >= stamp(prior.stockVerifiedAt) ? row : prior;
        items.set(sku, {...product, sku, sizes: stock.sizes || [], availability: stock.availability,
          stockVerifiedAt: stock.stockVerifiedAt || null});
      }
    }
    return [...items.values()];
  }

  return Object.freeze({defaults, fresh, quote, arrival, mergeProducts});
})();
if (typeof module !== 'undefined' && module.exports) module.exports = UsaCore;
