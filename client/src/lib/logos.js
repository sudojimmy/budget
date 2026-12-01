/**
 * Institution name → domain mapping.
 * Add entries here whenever a new institution is added.
 * Keys are lowercase — matching is case-insensitive and substring-aware.
 */
const DOMAIN_MAP = {
  // ── Canadian Big 6 ──────────────────────────────────────────
  'rbc':                    'rbc.com',
  'royal bank':             'rbc.com',
  'td':                     'td.com',
  'td bank':                'td.com',
  'cibc':                   'cibc.com',
  'bmo':                    'bmo.com',
  'bank of montreal':       'bmo.com',
  'scotiabank':             'scotiabank.com',
  'scotia':                 'scotiabank.com',
  'national bank':          'nbc.ca',
  'nbc':                    'nbc.ca',
  'hsbc':                   'hsbc.ca',

  // ── Online / Neo Banks ───────────────────────────────────────
  'tangerine':              'tangerine.ca',
  'eq bank':                'eqbank.ca',
  'eqbank':                 'eqbank.ca',
  'simplii':                'simplii.com',
  'motusbank':              'motusbank.ca',
  'manulife bank':          'manulife.com',
  'manual life':            'manulife.com',
  'alterna':                'alternabank.ca',
  'oaken':                  'oaken.com',

  // ── Brokerages / Wealth ──────────────────────────────────────
  'questrade':              'questrade.com',
  'wealthsimple':           'wealthsimple.com',
  'ibkr':                   'ibkr.com',
  'interactive brokers':    'ibkr.com',
  'fidelity':               'fidelity.ca',
  'qtrade':                 'qtrade.ca',
  'virtual brokers':        'virtualbrokers.ca',
  'disnat':                 'disnat.com',
  'edward jones':           'edwardjones.com',
  'raymond james':          'raymondjames.ca',
  'canaccord':              'canaccordgenuity.com',
  'etrade':                 'etrade.com',
  'e*trade':                'etrade.com',
  'sharework':              'shareworks.com',
  'shareworks':             'shareworks.com',

  // ── Credit Cards / Alt Lenders ───────────────────────────────
  'amex':                   'americanexpress.com',
  'american express':       'americanexpress.com',
  'rogers bank':            'rogersbank.com',
  'rogers':                 'rogersbank.com',
  'brim':                   'brimfinancial.com',
  'brim financial':         'brimfinancial.com',
  'triangle':               'canadiantire.ca',
  'canadian tire':          'canadiantire.ca',
  'pc financial':           'pcfinancial.ca',
  'mbna':                   'mbna.ca',
  'capital one':            'capitalone.ca',
  'home trust':             'hometrust.ca',
  'fairstone':              'fairstone.ca',

  // ── Insurance / Pension ──────────────────────────────────────
  'manulife':               'manulife.com',
  'sun life':               'sunlife.ca',
  'sunlife':                'sunlife.ca',
  'canada life':            'canadalife.com',
  'desjardins':             'desjardins.com',
  'empire life':            'empire.ca',
  'ia financial':           'ia.ca',
  'industrial alliance':    'ia.ca',

  // ── Crypto ──────────────────────────────────────────────────
  'shakepay':               'shakepay.com',
  'bitbuy':                 'bitbuy.ca',
  'coinsquare':             'coinsquare.com',
  'coinbase':               'coinbase.com',
  'kraken':                 'kraken.com',
  'binance':                'binance.com',
  'newton':                 'newton.co',
};

/**
 * Look up the logo URL for a given institution name.
 * Returns the Clearbit Logo API URL if a domain match is found, null otherwise.
 */
export function getLogoUrl(name) {
  const domain = resolveDomain(name);
  return domain ? `https://logo.clearbit.com/${domain}` : null;
}

/**
 * Fallback: Google's high-res favicon service (128 px).
 */
export function getFallbackLogoUrl(name) {
  const domain = resolveDomain(name);
  return domain ? `https://www.google.com/s2/favicons?domain=${domain}&sz=128` : null;
}

function resolveDomain(name) {
  if (!name) return null;
  const key = name.toLowerCase().trim();
  if (DOMAIN_MAP[key]) return DOMAIN_MAP[key];
  // Substring match — longest key wins to avoid false positives
  let best = null, bestLen = 0;
  for (const [k, v] of Object.entries(DOMAIN_MAP)) {
    if ((key.includes(k) || k.includes(key)) && k.length > bestLen) {
      best = v; bestLen = k.length;
    }
  }
  return best;
}
