import { randomUUID } from 'node:crypto'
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
  description: 'Synthetic bundle for the browser smoke test.',
  bundle: { id: 'bundle_commerce_ci' },
  variants: [{ calculated_price: { calculated_amount: 42, currency_code: 'aud' } }],
}

const bundle = {
  id: 'bundle_commerce_ci',
  title: product.title,
  product,
  items: [{ id: 'item_commerce_ci', quantity: 1, product: { id: 'prod_ci_brush', title: 'Cleaning Brush', variants: [{ calculated_price: { calculated_amount: 50, currency_code: 'aud' } }] } }],
}

const mixProducts = ["PLA", "PETG"].map((name, index) => ({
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

const option = (id, title, values) => ({
  id, title, values: values.map((value) => ({ id: `${id}-${value}`, value })),
})
const filamentVariant = (id, sku, colour, material, amount, quantity) => ({
  id, sku, title: `${colour} ${material}`,
  options: [{ option_id: 'colour', value: colour }, { option_id: 'material', value: material }],
  manage_inventory: true,
  inventory_quantity: quantity,
  calculated_price: { calculated_amount: amount, original_amount: amount, currency_code: 'aud' },
})
const filament = {
  id: 'prod_commerce_ci_filament',
  handle: 'ci-mixed-filament',
  title: 'CI Mixed Filament',
  options: [option('colour', 'Colour', ['Black', 'White']), option('material', 'Material', ['PLA', 'PETG'])],
  variants: [
    filamentVariant('ci_black_pla', 'BLACK-PLA', 'Black', 'PLA', 20, 12),
    filamentVariant('ci_white_petg', 'WHITE-PETG', 'White', 'PETG', 24, 12),
    filamentVariant('ci_black_petg', 'BLACK-PETG', 'Black', 'PETG', 23, 0),
  ],
}

const carts = new Map()
const respond = (res, status, body) => {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, content-type, x-publishable-api-key, x-medusa-locale',
  })
  res.end(JSON.stringify(body))
}
const readBody = async (req) => {
  let body = ''
  for await (const chunk of req) {
    body += chunk
    if (body.length > 4096) throw new Error('Fixture payload too large')
  }
  return JSON.parse(body)
}
const makeCart = () => ({
  id: `cart_ci_${randomUUID()}`, region_id: region.id, region, currency_code: 'aud',
  items: [], total: 0, subtotal: 0, item_subtotal: 0, item_total: 0,
  shipping_total: 0, tax_total: 0, discount_total: 0,
})

createServer(async (req, res) => {
  if (req.method === 'OPTIONS') return respond(res, 204, null)
  const url = new URL(req.url, 'http://127.0.0.1')
  const match = /^\/store\/carts\/([^/]+)(\/line-items-priced)?$/.exec(url.pathname)
  if (req.method === 'POST' && url.pathname === '/store/shopping-carts') {
    try {
      const { region_id, mix_digest, transfer_digest, ...unexpected } = await readBody(req)
      const isDigest = (value) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value)
      if (region_id !== region.id || Object.keys(unexpected).length ||
          !isDigest(mix_digest) || !isDigest(transfer_digest) || mix_digest === transfer_digest) {
        return respond(res, 400, { message: 'Invalid fixture shopping-cart grant' })
      }
      const cart = makeCart()
      carts.set(cart.id, cart)
      return respond(res, 200, { id: cart.id, guest: true })
    } catch {
      return respond(res, 400, { message: 'Invalid fixture shopping-cart payload' })
    }
  }
  if (req.method === 'POST' && url.pathname === '/store/carts') {
    try {
      const payload = await readBody(req)
      if (payload.region_id !== region.id) return respond(res, 400, { message: 'Wrong fixture region' })
      const cart = makeCart()
      carts.set(cart.id, cart)
      return respond(res, 200, { cart })
    } catch {
      return respond(res, 400, { message: 'Invalid fixture cart payload' })
    }
  }
  if (match && carts.has(match[1])) {
    const cart = carts.get(match[1])
    if (req.method === 'GET' && !match[2]) return respond(res, 200, { cart })
    if (req.method === 'POST' && match[2]) {
      try {
        const { variant_id, quantity } = await readBody(req)
        const variant = filament.variants.find(({ id }) => id === variant_id)
        if (!variant || !Number.isInteger(quantity) || quantity < 1 || quantity > variant.inventory_quantity) {
          return respond(res, 400, { message: 'Invalid fixture cart item' })
        }
        const unit_price = variant.calculated_price.calculated_amount
        cart.items.push({
          id: `item_ci_${randomUUID()}`, variant_id, variant, quantity, unit_price,
          title: filament.title, product_title: filament.title, product_handle: filament.handle,
          variant_title: variant.title, total: unit_price * quantity,
        })
        cart.total = cart.items.reduce((sum, item) => sum + item.total, 0)
        cart.subtotal = cart.item_subtotal = cart.item_total = cart.total
        return respond(res, 200, { cart })
      } catch {
        return respond(res, 400, { message: 'Invalid fixture line item payload' })
      }
    }
  }
  const handle = url.searchParams.get('handle[]') ?? url.searchParams.get('handle')
  const catalog = handle
    ? [product, filament].filter((entry) => entry.handle === handle)
    : url.searchParams.get('fields') === 'handle'
      ? [product, filament]
      : url.searchParams.get('fields')?.includes('*bundle') ? [product] :
        url.searchParams.get('fields')?.includes('*variants.calculated_price') ? mixProducts : []
  const routes = {
    '/health': { ready: true },
    '/store/filament-bulk': { offer: {
      tiers: [{ minimum: 5, discount_percent: 10 }, { minimum: 10, discount_percent: 20 }],
      product_ids: mixProducts.map(product => product.id),
      variant_ids: mixProducts.flatMap(product => product.variants.map(variant => variant.id)),
    } },
    '/store/regions': { regions: [region], count: 1 },
    '/store/products': { products: catalog, count: catalog.length, offset: 0, limit: 100 },
    '/store/collections': { collections: [], count: 0 },
    '/store/product-categories': { product_categories: [], count: 0 },
    '/store/bundle-products/bundle_commerce_ci': { bundle_product: bundle },
  }
  const known = req.method === 'GET' && Object.hasOwn(routes, url.pathname)
  respond(res, known ? 200 : 404, known ? routes[url.pathname] : { message: 'Not a fixture route' })
}).listen(9031, '127.0.0.1')
