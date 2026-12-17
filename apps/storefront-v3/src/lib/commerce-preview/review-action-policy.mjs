// Local review candidate; not wired into any deployed app.
// Source/export pairs, not caller-supplied paths, identify Next actions.
const groups = {
  'app/actions/review-cart.ts': {
    shell: ['reviewCartAction'],
  },
  'app/actions/auth.ts': {
    shell: ['getSessionAction', 'logoutAction'],
    signIn: ['loginAction'],
    address: ['getAddressesAction'],
  },
  'app/actions/filament-mix.ts': {
    shell: ['addFilamentMixAction'],
  },
  'app/actions/regions.ts': {
    shell: ['getPricingContextAction'],
  },
  'app/actions/checkout.ts': {
    checkout: ['getShippingOptionsAction', 'getLiveShippingRatesAction',
      'setAddressesAction', 'setShippingMethodAction'],
    payment: ['initPaymentSessionAction', 'completeCartAction'],
  },
  'app/actions/stripe-return.ts': {
    paymentReturn: ['inspectStripeReturn', 'finishStripeReturn'],
  },
  'features/search/actions/unified-search.ts': {
    shell: ['searchAll'],
  },
};

const src = 'apps/storefront-v3/src/';
const sha = /^[0-9a-f]{42}$/;

export function compileActions(manifest) {
  if (!manifest?.node || typeof manifest.node !== 'object' || Array.isArray(manifest.node)) {
    throw Error('A Node Next server reference manifest is required');
  }
  const names = new Map();
  for (const [module, grouped] of Object.entries(groups)) {
    for (const [scope, exports] of Object.entries(grouped)) {
      for (const name of exports) names.set(module + ':' + name, scope);
    }
  }
  const allowed = new Map();
  const found = new Set();
  for (const [id, { filename, exportedName }] of Object.entries(manifest.node)) {
    const key = (filename?.startsWith(src) ? filename.slice(src.length) : filename) + ':' + exportedName;
    const scope = names.get(key);
    if (!scope) continue;
    if (!sha.test(id) || found.has(key)) throw Error('Invalid or ambiguous commerce action binding');
    found.add(key);
    allowed.set(id, scope);
  }
  if (found.size !== names.size) throw Error('Required reviewed commerce action missing from this build');
  return allowed;
}

const shell = new Set(['/', '/shop', '/search', '/cart', '/bundles', '/filament-mix',
  '/checkout', '/checkout/status', '/sign-in', '/account', '/account/orders',
  '/privacy-policy', '/terms-and-conditions', '/returns', '/shipping', '/about', '/faq',
  '/brands', '/collections', '/help', '/deals']);
const dynamic = /^(?:\/(?:products|bundles|brands|collections)\/[a-z0-9][a-z0-9-]{0,127}|\/categories(?:\/[a-z0-9][a-z0-9-]{0,127}){1,8}|\/(?:order\/confirmed|account\/orders)\/order_[A-Za-z0-9]{1,96})$/;
const legalPath = /^\/[a-zA-Z0-9_./-]*$/;
const localAsset = /^(?:\/brand\/(?:logos|social)\/[a-zA-Z0-9-]+\.(?:png|svg)|\/favicons\/[a-zA-Z0-9.-]+|\/favicon\.ico)$/;
const staticAsset = /^\/_next\/static\/[a-zA-Z0-9_./()[\]-]+$/
const localImage = /^\/brand\/logos\/[a-zA-Z0-9-]+\.png$/;
const nativeOrigin = 'https://commerce-preview.3dbytetech.com.au';

export function allowsCommerceRequest({ path, method, origin, fetchSite, action,
  image, sandboxReady = false, actionMap }) {
  if (typeof path === 'string' && path.startsWith('/_next/static/')) {
    if ((method !== 'GET' && method !== 'HEAD') || action) return false;
    // Only brackets/parentheses used in emitted route chunks may be escaped.
    const decoded = path.replace(/%(?:28|29|5B|5D)/gi, part => decodeURIComponent(part));
    return staticAsset.test(decoded) && !decoded.includes('//') &&
      !decoded.split('/').some(part => part === '.' || part === '..');
  }
  if (typeof path !== 'string' || !legalPath.test(path) ||
    path.split('/').some(p => p === '.' || p === '..') || path.includes('//')) return false;
  const page = shell.has(path) || dynamic.test(path);
  if (method === 'GET' || method === 'HEAD') {
    if (action) return false;
    return page || localAsset.test(path) ||
      (path === '/checkout/confirmation' && method === 'GET' && sandboxReady) ||
      (path === '/_next/image' && typeof image === 'string' && localImage.test(image)) ||
      (method === 'GET' && ['/store/products', '/api/filter-labels', '/api/health'].includes(path));
  }
  if (method !== 'POST' || origin !== nativeOrigin ||
    (fetchSite !== undefined && fetchSite !== null && fetchSite !== 'same-origin')) return false;
  // Keep existing body/projection validation on the Meili handler. This is not
  // permission to create a generic Medusa, Meili or Strapi proxy.
  if (path === '/indexes/preview_products/search') return !action;
  if (!page || typeof action !== 'string' || !sha.test(action)) return false;
  switch (actionMap?.get(action)) {
    case 'shell': return true;
    case 'signIn': return path === '/sign-in';
    case 'address': return path === '/checkout';
    case 'checkout': return path === '/checkout';
    case 'payment': return sandboxReady && path === '/checkout';
    case 'paymentReturn': return sandboxReady && path === '/checkout/status';
    default: return false;
  }
}
