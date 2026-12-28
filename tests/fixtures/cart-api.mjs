// Loopback-only Medusa fixture for the guest bundle journey. No upstream requests.
import { createServer } from "node:http"
import { randomUUID } from "node:crypto"

const region = {
  id: "reg_au",
  name: "Australia",
  currency_code: "aud",
  countries: [{ iso_2: "au" }],
}
function product(id, title) {
  return {
    id,
    title,
    handle: id,
    options: [],
    images: [],
    tags: [],
    categories: [],
    variants: [
      {
        id: "variant_" + id,
        title: "Default Variant",
        options: [],
        manage_inventory: false,
        calculated_price: {
          currency_code: "aud",
          calculated_amount: 20,
          original_amount: 20,
        },
      },
    ],
  }
}
const kit = {
  ...product("ci-cart-bundle", "Mobile Test Kit"),
  bundle: { id: "bundle_kit" },
}
const parts = [product("radio", "Test radio"), product("motor", "Test motor")]
const items = parts.map((part) => ({
  id: "item_" + part.id,
  quantity: 1,
  product: part,
}))
const bundle = { id: kit.bundle.id, title: kit.title, product: kit, items }
const carts = new Map()
let unavailable = false

createServer(async (req, res) => {
  const { pathname } = new URL(req.url, "http://127.0.0.1")
  const reply = (data, status = 200) => {
    res.writeHead(status, {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "http://127.0.0.1:3017",
      "Access-Control-Allow-Credentials": "true",
      "Access-Control-Allow-Headers":
        req.headers["access-control-request-headers"] || "content-type",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    })
    res.end(JSON.stringify(data))
  }
  if (req.method === "OPTIONS" || pathname === "/health") return reply({})
  if (req.method === "POST" && ["/fixture/offline", "/fixture/online"].includes(pathname)) {
    unavailable = pathname === "/fixture/offline"
    return reply({ unavailable })
  }
  if (unavailable && pathname.startsWith("/store/")) {
    return reply({ message: "Temporary outage" }, 503)
  }
  if (pathname === "/store/regions") return reply({ regions: [region] })
  if (pathname === "/store/products")
    return reply({ products: [kit], count: 1 })
  if (pathname === "/store/bundle-products/" + bundle.id)
    return reply({ bundle_product: bundle })
  if (pathname === "/store/shopping-carts" && req.method === "POST") {
    const cart = {
      id: "cart_" + randomUUID(),
      region,
      region_id: region.id,
      currency_code: "aud",
      items: [],
      total: 0,
    }
    carts.set(cart.id, cart)
    return reply({ id: cart.id, guest: true })
  }
  const match = pathname.match(
    /^\/store\/carts\/(cart_[a-f0-9-]+)(\/line-item-bundles)?$/
  )
  if (match) {
    const cart = carts.get(match[1])
    if (!cart) return reply({}, 404)
    if (!match[2] && req.method === "GET") return reply({ cart })
    if (match[2] && req.method === "POST") {
      let body = ""
      for await (const chunk of req) {
        body += chunk
        if (body.length > 16384) return reply({}, 413)
      }
      let order
      try {
        order = JSON.parse(body)
      } catch {
        return reply({}, 400)
      }
      if (
        order?.bundle_id !== bundle.id ||
        order.quantity !== 1 ||
        !Array.isArray(order.items) ||
        order.items.length !== items.length ||
        !items.every((item) =>
          order.items.some(
            (entry) =>
              entry?.item_id === item.id &&
              entry.variant_id === item.product.variants[0].id
          )
        )
      )
        return reply({}, 422)
      cart.items = parts.map((part) => ({
        id: "line_" + part.id,
        title: part.title,
        product_title: part.title,
        product: part,
        variant: part.variants[0],
        quantity: 1,
        unit_price: 20,
        subtotal: 20,
        total: 20,
        metadata: {
          bundle_id: bundle.id,
          bundle_title: kit.title,
          bundle_product_handle: kit.handle,
          bundle_quantity: 1,
        },
      }))
      cart.total = cart.subtotal = 40
      return reply({ cart })
    }
  }
  if (pathname.startsWith("/api/")) return reply({ data: [] })
  if (pathname.startsWith("/store/") && req.method === "GET")
    return reply({
      product_categories: [],
      collections: [],
      bundles: [],
      products: [],
      documents: [],
    })
  return reply({}, 404)
}).listen(9418, "127.0.0.1")
