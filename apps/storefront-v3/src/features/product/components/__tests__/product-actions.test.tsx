import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { ProductTemplate } from "../../templates/product-template"
import { ProductActions } from "../product-actions"
import type { MedusaProduct, MedusaProductVariant, MedusaProductVariantWithPreorder } from "@/lib/medusa/types"

const addItem = jest.fn()
const toast = jest.fn()
const setOptions = jest.fn()
const onVariantChange = jest.fn()
const priceDisplayMock = jest.fn()
const mockGetStockStatus = jest.fn((..._args: unknown[]) => ({ status: "preorder", quantity: 0 }))
const mockSocialShare = jest.fn()

let mockInitialVariantId: string | null = null
const mockAddToRecentlyViewed = jest.fn()

jest.mock("nuqs", () => ({
  useQueryState: () => jest.requireActual<typeof import("react")>("react").useState(mockInitialVariantId),
}))

jest.mock("../product-gallery", () => ({ ProductGallery: () => null }))
jest.mock("../product-breadcrumbs", () => ({ ProductBreadcrumbs: () => null }))
jest.mock("../product-support-panel", () => ({ ProductSupportPanel: () => null }))
jest.mock("../product-documents-panel", () => ({ ProductDocumentsPanel: () => null }))
jest.mock("../product-compatibility-panel", () => ({ ProductCompatibilityPanel: () => null }))
jest.mock("@/components/product/recently-viewed-products", () => ({ RecentlyViewedProducts: () => null }))
jest.mock("@/lib/hooks/use-recently-viewed", () => ({
  useRecentlyViewed: () => ({ addToRecentlyViewed: mockAddToRecentlyViewed }),
}))

jest.mock("@/context/cart-context", () => ({
  useCart: () => ({ addItem }),
}))

jest.mock("@/lib/hooks/use-toast", () => ({
  useToast: () => ({ toast }),
}))

jest.mock("next/navigation", () => ({
  usePathname: () => "/products/test-product",
}))

jest.mock("../social-share", () => ({
  SocialShare: (props: unknown) => {
    mockSocialShare(props)
    return <div data-testid="social-share" />
  },
}))

jest.mock("../product-shipping-estimate", () => ({
  ProductShippingEstimate: () => <div data-testid="product-shipping-estimate" />,
}))

jest.mock("@/components/ui/price-display", () => ({
  PriceDisplay: (props: unknown) => {
    priceDisplayMock(props)
    return <div data-testid="price-display" />
  },
}))

jest.mock("@/components/ui/size-guide", () => ({
  SizeGuideButton: () => <button>Size Guide</button>,
  shouldShowSizeGuide: () => ({ shouldShow: false }),
}))

jest.mock("@/components/ui/payment-method-support", () => ({
  PaymentMethodSupport: () => <div data-testid="payment-method-support" />,
}))

jest.mock("@/components/ui/stock-status-badge", () => ({
  StockStatusBadge: () => <div data-testid="stock-status-badge" />,
  getStockStatus: (...args: unknown[]) => mockGetStockStatus(...args),
}))

jest.mock("../notify-me-button", () => ({
  NotifyMeButton: () => <button>Notify Me</button>,
}))

jest.mock("../product-wishlist-button", () => ({
  ProductWishlistButton: () => <button>Wishlist</button>,
}))

jest.mock("../available-in-bundles", () => ({
  AvailableInBundles: () => <div data-testid="available-in-bundles" />,
}))

jest.mock("lucide-react", () => ({
  CheckCircle2: () => <span />,
  AlertTriangle: () => <span />,
  XCircle: () => <span />,
}))

const createVariant = (overrides: Partial<MedusaProductVariantWithPreorder> = {}): MedusaProductVariant =>
  ({
    id: "variant_1",
    title: "Default Variant",
    inventory_quantity: 0,
    manage_inventory: true,
    preorder_variant: {
      status: "enabled",
      available_date: "2999-01-01T00:00:00.000Z",
      prices: [{ amount: 80, currency_code: "usd" }],
    },
    prices: [{ amount: 100, currency_code: "usd" }],
    options: [],
    ...overrides,
  }) as MedusaProductVariant

const product = {
  id: "prod_1",
  title: "Pre-order Product",
  description: "A product that can be pre-ordered.",
  variants: [createVariant()],
  options: [],
  thumbnail: "/product.jpg",
} as unknown as MedusaProduct

describe("ProductActions", () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockGetStockStatus.mockReturnValue({ status: "preorder", quantity: 0 })
  })

  it("does not offer the first SKU if the selected variant is unresolved", async () => {
    const user = userEvent.setup()
    const first = createVariant({ sku: "BLACK-PLA" })

    render(
      <ProductActions
        product={{ ...product, variants: [first] }}
        selectedVariant={undefined}
        onVariantChange={onVariantChange}
        options={{}}
        setOptions={setOptions}
      />
    )

    expect(screen.queryByText("SKU BLACK-PLA")).not.toBeInTheDocument()
    expect(screen.getByRole("status")).toHaveTextContent(/choose an available/i)
    const unavailable = screen.getByRole("button", { name: /select options/i })
    expect(unavailable).toBeDisabled()
    await user.click(unavailable)
    expect(addItem).not.toHaveBeenCalled()
  })

  it("shows preorder call-to-action for preorder variants", () => {
    render(
      <ProductActions
        product={product}
        selectedVariant={product.variants?.[0]}
        onVariantChange={onVariantChange}
        options={{}}
        setOptions={setOptions}
      />
    )

    expect(screen.getByRole("button", { name: /pre-order now/i })).toBeEnabled()
    expect(screen.queryByText("Notify Me")).not.toBeInTheDocument()
  })

  it("adds preorder variants to cart", async () => {
    const user = userEvent.setup()

    render(
      <ProductActions
        product={product}
        selectedVariant={product.variants?.[0]}
        onVariantChange={onVariantChange}
        options={{}}
        setOptions={setOptions}
      />
    )

    await user.click(screen.getByRole("button", { name: /pre-order now/i }))

    expect(addItem).toHaveBeenCalledWith("variant_1", 1)
    expect(toast).toHaveBeenCalledWith({
      title: "Added to cart",
      description: "Pre-order Product has been added to your cart.",
    })
  })

  it("adds the selected PDP quantity to cart", async () => {
    const user = userEvent.setup()

    render(
      <ProductActions
        product={product}
        selectedVariant={product.variants?.[0]}
        onVariantChange={onVariantChange}
        options={{}}
        setOptions={setOptions}
      />
    )

    await user.click(screen.getByRole("button", { name: /increase quantity/i }))
    await user.click(screen.getByRole("button", { name: /increase quantity/i }))
    await user.click(screen.getByRole("button", { name: /pre-order now/i }))

    expect(addItem).toHaveBeenCalledWith("variant_1", 3)
  })

  it("keeps the normal Add to Cart next to an eligible variant’s offer", async () => {
    const user = userEvent.setup()
    mockGetStockStatus.mockReturnValue({ status: "in-stock", quantity: 10 })
    const variant = createVariant({
      title: "White",
      preorder_variant: undefined,
      inventory_quantity: 10,
      prices: [{ amount: 25, currency_code: "aud" }],
    })

    render(
      <ProductActions
        product={{ ...product, variants: [variant] }}
        selectedVariant={variant}
        onVariantChange={onVariantChange}
        options={{}}
        setOptions={setOptions}
        filamentCatalogue={{
          offer: {
            product_ids: [product.id], variant_ids: [variant.id],
            tiers: [{ minimum: 5, discount_percent: 10 }, { minimum: 10, discount_percent: 20 }],
          },
          groups: [{ id: product.id, title: "PLA", options: [{
            id: variant.id, title: "White", regularPrice: 25, max: 10,
          }] }],
        }}
      />
    )

    expect(screen.getByText(/This option counts/)).toBeVisible()
    expect(screen.getByText("Choose more colours")).toBeVisible()
    await user.click(screen.getByRole("button", { name: "Increase quantity" }))
    await user.click(screen.getByRole("button", { name: /^Add to Cart$/i }))
    expect(addItem).toHaveBeenCalledWith(variant.id, 2)
  })

  it("passes preorder pricing to the price display", () => {
    render(
      <ProductActions
        product={product}
        selectedVariant={product.variants?.[0]}
        onVariantChange={onVariantChange}
        options={{}}
        setOptions={setOptions}
      />
    )

    expect(priceDisplayMock).toHaveBeenCalledWith(
      expect.objectContaining({
        label: "Pre-order price",
        price: { amount: 80, currency_code: "usd" },
        size: "lg",
      })
    )
  })

  it("shows preorder availability separately from the stock badge", () => {
    render(
      <ProductActions
        product={product}
        selectedVariant={product.variants?.[0]}
        onVariantChange={onVariantChange}
        options={{}}
        setOptions={setOptions}
      />
    )

    expect(screen.getByText(/Available on/i)).toBeInTheDocument()
  })

  it("renders product sharing as a compact header action", () => {
    render(
      <ProductActions
        product={product}
        selectedVariant={product.variants?.[0]}
        onVariantChange={onVariantChange}
        options={{}}
        setOptions={setOptions}
      />
    )

    expect(mockSocialShare).toHaveBeenCalledWith(
      expect.objectContaining({
        productTitle: "Pre-order Product",
        productDescription: "A product that can be pre-ordered.",
        productImage: "/product.jpg",
        variant: "compact",
      })
    )
  })

  it("keeps product sharing below the title instead of sharing the title row", () => {
    render(
      <ProductActions
        product={product}
        selectedVariant={product.variants?.[0]}
        onVariantChange={onVariantChange}
        options={{}}
        setOptions={setOptions}
      />
    )

    const identityBlock = screen.getByTestId("product-identity")

    expect(identityBlock).toContainElement(
      screen.getByRole("heading", { name: "Pre-order Product" })
    )
    expect(identityBlock).toContainElement(screen.getByTestId("social-share"))
    expect(screen.getByTestId("product-title-row")).not.toContainElement(
      screen.getByTestId("social-share")
    )
  })

  it("hides default-only option groups on the normal product PDP", () => {
    const defaultOptionProduct = {
      ...product,
      variants: [
        createVariant({
          title: "Default Title",
          options: [
            {
              id: "optval_default",
              option_id: "opt_default",
              value: "Default",
            },
          ],
        }),
      ],
      options: [
        {
          id: "opt_default",
          title: "Default",
          values: [
            {
              id: "optval_default",
              option_id: "opt_default",
              value: "Default",
            },
          ],
        },
      ],
    } as unknown as MedusaProduct

    render(
      <ProductActions
        product={defaultOptionProduct}
        selectedVariant={defaultOptionProduct.variants?.[0]}
        onVariantChange={onVariantChange}
        options={{}}
        setOptions={setOptions}
      />
    )

    expect(screen.queryByText(/^Default$/)).not.toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Default" })).not.toBeInTheDocument()
  })

  it("shows notify-me controls instead of an add-to-cart action when out of stock", () => {
    mockGetStockStatus.mockReturnValue({ status: "out-of-stock", quantity: 0 })

    render(
      <ProductActions
        product={product}
        selectedVariant={product.variants?.[0]}
        onVariantChange={onVariantChange}
        options={{}}
        setOptions={setOptions}
      />
    )

    expect(screen.getByRole("button", { name: /notify me/i })).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: /add to cart/i })).not.toBeInTheDocument()
  })
})


describe("standalone product variant selection", () => {
  const filament = {
    ...product,
    options: [
      { id: "colour", title: "Colour", values: [
        { id: "black", value: "Black" }, { id: "white", value: "White" },
      ] },
      { id: "material", title: "Material", values: [
        { id: "pla", value: "PLA" }, { id: "petg", value: "PETG" },
      ] },
    ],
    variants: [
      createVariant({
        id: "black-pla", sku: "BLACK-PLA", preorder_variant: undefined,
        prices: [{ amount: 20, currency_code: "aud" }],
        options: [{ id: "black", option_id: "colour", value: "Black" }, { id: "pla", option_id: "material", value: "PLA" }],
      }),
      createVariant({
        id: "white-petg", sku: "WHITE-PETG", preorder_variant: undefined,
        prices: [{ amount: 24, currency_code: "aud" }],
        options: [{ id: "white", option_id: "colour", value: "White" }, { id: "petg", option_id: "material", value: "PETG" }],
      }),
    ],
  } as MedusaProduct

  beforeEach(() => {
    jest.clearAllMocks()
    mockInitialVariantId = null
    mockGetStockStatus.mockReturnValue({ status: "in-stock", quantity: 10 })
  })

  it("retains the purchase default for a bare product URL", async () => {
    const user = userEvent.setup()
    render(<ProductTemplate product={filament} />)
    expect(screen.getByRole("button", { name: "Black" })).toHaveAttribute("aria-pressed", "true")
    await user.click(screen.getByRole("button", { name: /add to cart/i }))
    expect(addItem).toHaveBeenCalledWith("black-pla", 1)
  })

  it("adds the exact SKU and price selected by a valid link", async () => {
    mockInitialVariantId = "white-petg"
    const user = userEvent.setup()
    render(<ProductTemplate product={filament} />)
    expect(screen.getByRole("button", { name: "White" })).toHaveAttribute("aria-pressed", "true")
    expect(screen.getByRole("button", { name: "PETG" })).toHaveAttribute("aria-pressed", "true")
    expect(screen.getByText("SKU WHITE-PETG")).toBeInTheDocument()
    expect(priceDisplayMock).toHaveBeenLastCalledWith(expect.objectContaining({
      price: { amount: 24, currency_code: "aud" },
    }))
    await user.click(screen.getByRole("button", { name: /add to cart/i }))
    expect(addItem.mock.calls).toEqual([["white-petg", 1]])
  })

  it("requires a complete, valid choice after a retired link", async () => {
    mockInitialVariantId = "retired"
    const user = userEvent.setup()
    render(<ProductTemplate product={filament} />)

    expect(screen.getByRole("status")).toHaveTextContent(/unavailable/i)
    expect(screen.queryByTestId("price-display")).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: /select options/i })).toBeDisabled()
    await user.click(screen.getByRole("button", { name: "White" }))
    expect(screen.getByRole("button", { name: /select options/i })).toBeDisabled()
    await user.click(screen.getByRole("button", { name: "PLA" }))
    expect(screen.getByRole("button", { name: /select options/i })).toBeDisabled()
    expect(addItem).not.toHaveBeenCalled()

    await user.click(screen.getByRole("button", { name: "PETG" }))
    await user.click(screen.getByRole("button", { name: /add to cart/i }))
    expect(addItem.mock.calls).toEqual([["white-petg", 1]])
  })

  it("requires an explicit choice even if a retired link has one replacement option", async () => {
    mockInitialVariantId = "retired"
    const user = userEvent.setup()
    render(<ProductTemplate product={{ ...filament, options: [], variants: [filament.variants![0]] }} />)
    expect(screen.getByRole("button", { name: /select options/i })).toBeDisabled()
    expect(addItem).not.toHaveBeenCalled()
    await user.click(screen.getByRole("button", { name: "Choose available option" }))
    await user.click(screen.getByRole("button", { name: /add to cart/i }))
    expect(addItem.mock.calls).toEqual([["black-pla", 1]])
  })

  it("does not restore the default when the shopper picks a missing combination", async () => {
    const user = userEvent.setup()
    render(<ProductTemplate product={filament} />)
    await user.click(screen.getByRole("button", { name: "White" }))
    const unavailable = screen.getByRole("button", { name: /select options/i })
    expect(unavailable).toBeDisabled()
    expect(screen.getByRole("button", { name: "White" })).toHaveAttribute("aria-pressed", "true")
    expect(screen.queryByText("SKU BLACK-PLA")).not.toBeInTheDocument()
    await user.click(unavailable)
    expect(addItem).not.toHaveBeenCalled()
    await user.click(screen.getByRole("button", { name: "Black" }))
    await user.click(screen.getByRole("button", { name: /add to cart/i }))
    expect(addItem.mock.calls).toEqual([["black-pla", 1]])
  })
})
