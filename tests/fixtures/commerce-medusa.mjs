import { createServer } from 'node:http'

const region = {
  id: 'reg_commerce_ci_au',
  name: 'Australia',
  currency_code: 'aud',
  countries: [{ iso_2: 'au', display_name: 'Australia' }],
}

const product = {
  id: 'prod_commerce_ci_bundle',
  handle: 'ci-printer-care-kit',
  title: 'CI Printer Care Kit',
  images: [],
  options: [],
  description: 'Synthetic bundle for the browser smoke test.',
  bundle: { id: 'bundle_commerce_ci' },
  variants: [{ id: 'variant_ci_bundle', title: 'Default', options: [], calculated_price: { calculated_amount: 42, currency_code: 'aud' } }],
}

const standalone = {
  ...product,
  id: 'prod_ci_standalone',
  handle: 'ci-standalone',
  title: 'CI Standalone',
  bundle: undefined,
}

const bundle = {
  id: 'bundle_commerce_ci',
  title: product.title,
  product,
  items: [{ id: 'item_commerce_ci', quantity: 1, product: { id: 'prod_ci_brush', title: 'Cleaning Brush', variants: [{ calculated_price: { calculated_amount: 50, currency_code: 'aud' } }] } }],
}

const filament = ["PLA", "PETG"].map((name, index) => ({
  id: `prod_ci_${name.toLowerCase()}`,
  title: `CI ${name}`,
  variants: [{
    id: `variant_ci_${name.toLowerCase()}`,
    title: index ? "Blue" : "Black",
    manage_inventory: true,
    inventory_quantity: 8,
    calculated_price: { calculated_amount: 20 + index, currency_code: "aud" },
  }],
}))

createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1')
  const handle = url.searchParams.get('handle') || url.searchParams.get('handle[]')
  const catalog = handle ? [product, standalone].filter(entry => entry.handle === handle) : url.searchParams.get('fields')?.includes('*bundle') ? [product] :
    url.searchParams.get('fields')?.includes('*variants.calculated_price') ? filament : []
  const routes = {
    '/api/product-descriptions': { data: [], meta: {} },
    '/health': { ready: true },
    '/store/filament-bulk': { offer: {
      tiers: [{ minimum: 5, discount_percent: 10 }, { minimum: 10, discount_percent: 20 }],
      product_ids: filament.map(product => product.id),
      variant_ids: filament.flatMap(product => product.variants.map(variant => variant.id)),
    } },
    '/store/regions': { regions: [region], count: 1 },
    '/store/products': { products: catalog, count: catalog.length, offset: 0, limit: 100 },
    '/store/collections': { collections: [], count: 0 },
    '/store/product-categories': { product_categories: [], count: 0 },
    '/store/bundle-products/bundle_commerce_ci': { bundle_product: bundle },
  }
  const known = req.method === 'GET' && Object.hasOwn(routes, url.pathname)
  res.writeHead(known ? 200 : 404, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
  })
  res.end(JSON.stringify(known ? routes[url.pathname] : { message: 'Not a fixture route' }))
}).listen(9031, '127.0.0.1')
