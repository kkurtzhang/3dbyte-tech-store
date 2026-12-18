const mockCookies = jest.fn()
const mockRevalidatePath = jest.fn()
const mockUpdateCart = jest.fn()
const mockGetCart = jest.fn()
const mockGetFilamentBulkOffer = jest.fn()
const mockInitiatePaymentSession = jest.fn()
const mockGetShippingOptions = jest.fn()
const mockGetLiveShippingRates = jest.fn()
const mockAddShippingMethod = jest.fn()
const mockCalculateShippingOption = jest.fn()
const mockCompletePreorderCart = jest.fn()

jest.mock("next/headers", () => ({
  cookies: (...args: unknown[]) => mockCookies(...args)
}))

jest.mock("next/cache", () => ({
  revalidatePath: (...args: unknown[]) => mockRevalidatePath(...args)
}))

jest.mock("@/lib/medusa/cart", () => ({
  updateCart: (...args: unknown[]) => mockUpdateCart(...args),
  initiatePaymentSession: (...args: unknown[]) =>
    mockInitiatePaymentSession(...args),
  getCart: (...args: unknown[]) => mockGetCart(...args),
  addShippingMethod: (...args: unknown[]) => mockAddShippingMethod(...args),
  completePreorderCart: (...args: unknown[]) => mockCompletePreorderCart(...args),
  getShippingOptions: (...args: unknown[]) => mockGetShippingOptions(...args),
  calculateShippingOption: (...args: unknown[]) =>
    mockCalculateShippingOption(...args)
}))

jest.mock("@/lib/medusa/filament-bulk", () => ({
  getFilamentBulkOffer: () => mockGetFilamentBulkOffer(),
}))

jest.mock("@/lib/medusa/shipping", () => ({
  getLiveShippingRates: (...args: unknown[]) => mockGetLiveShippingRates(...args)
}))

import {
  completeCartAction,
  getShippingOptionsAction,
  initPaymentSessionAction,
  setAddressesAction,
  setShippingMethodAction,
} from "../checkout"

const cookieStore = {
  get: jest.fn(() => ({ value: "cart_123" })),
  delete: jest.fn(),
  set: jest.fn(),
}

describe("checkout actions", () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockCookies.mockResolvedValue(cookieStore)
    mockGetCart.mockResolvedValue({ id: "cart_123" })
    mockGetFilamentBulkOffer.mockResolvedValue(null)
    mockUpdateCart.mockResolvedValue({ id: "cart_123" })
    mockGetLiveShippingRates.mockResolvedValue({ rates: [] })
    mockCalculateShippingOption.mockResolvedValue(9.95)
    mockCompletePreorderCart.mockResolvedValue({ id: "order_123" })
    process.env.ORDER_ACCESS_TOKEN_SECRET =
      "test-order-access-secret-that-is-at-least-32-bytes"
    mockInitiatePaymentSession.mockResolvedValue({
      payment_collection: {
        payment_sessions: [
          {
            provider_id: "pp_stripe_stripe",
            data: { id: "pi_assigned", client_secret: "pi_assigned_secret_mock" }
          }
        ]
      }
    })
  })

  it("issues an HTTP-only proof cookie for the completed order", async () => {
    await expect(completeCartAction()).resolves.toMatchObject({
      success: true,
      order: { id: "order_123" },
    })

    expect(cookieStore.set).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "_3db_order_access",
        value: expect.any(String),
        httpOnly: true,
        sameSite: "lax",
        path: "/order/confirmed",
        maxAge: 3600,
      })
    )
  })

  it("uses Medusa's registered Stripe payment provider id", async () => {
    await expect(initPaymentSessionAction()).resolves.toMatchObject({
      success: true,
      paymentCollection: {
        payment_sessions: [
          expect.objectContaining({
            provider_id: "pp_stripe_stripe",
            data: { id: "pi_assigned", client_secret: "pi_assigned_secret_mock" },
          }),
        ],
      },
    })

    expect(mockInitiatePaymentSession).toHaveBeenCalledWith({
      cart: { id: "cart_123" },
      data: {
        payment_method_types: ["card"],
      },
      providerId: "pp_stripe_stripe"
    })
  })

  it("reprices the affected AU cart before Stripe reads the new quote", async () => {
    mockGetCart.mockResolvedValue({
      id: "cart_123", currency_code: "aud", total: 100,
      items: [{ variant_id: "variant_filament" }],
    })
    mockGetFilamentBulkOffer.mockResolvedValue({ variant_ids: ["variant_filament"] })
    const newCart = { id: "cart_123", currency_code: "aud", total: 90 }
    mockUpdateCart.mockResolvedValue(newCart)

    await expect(initPaymentSessionAction()).resolves.toMatchObject({ success: true })
    expect(mockUpdateCart).toHaveBeenCalledWith({
      cartId: "cart_123", data: { additional_data: { filament_price_review: true } },
    })
    expect(mockInitiatePaymentSession).toHaveBeenCalledWith(expect.objectContaining({ cart: newCart }))
  })

  it("refreshes an old automatic offer even when the current catalogue is empty", async () => {
    mockGetCart.mockResolvedValue({
      id: "cart_123", currency_code: "aud", promotions: [{ code: "FILAMENT-MIX-5" }],
    })
    await initPaymentSessionAction()
    expect(mockUpdateCart).toHaveBeenCalledTimes(1)
  })

  it("does not reprice a cart that already has a payment collection", async () => {
    mockGetCart.mockResolvedValue({
      id: "cart_123", currency_code: "aud", promotions: [{ code: "FILAMENT-MIX-5" }],
      payment_collection: { id: "pay_col_existing" },
    })
    await initPaymentSessionAction()
    expect(mockGetFilamentBulkOffer).not.toHaveBeenCalled()
    expect(mockUpdateCart).not.toHaveBeenCalled()
  })

  it("does not start payment if creating the fresh quote conflicts", async () => {
    mockGetCart.mockResolvedValue({
      id: "cart_123", currency_code: "aud", promotions: [{ code: "FILAMENT-MIX-5" }],
    })
    mockUpdateCart.mockRejectedValueOnce(new Error("Checkout pricing was already prepared."))
    await expect(initPaymentSessionAction()).resolves.toMatchObject({ success: false })
    expect(mockInitiatePaymentSession).not.toHaveBeenCalled()
  })

  it("returns a support-safe payment setup error for Stripe key permission failures", async () => {
    mockInitiatePaymentSession.mockRejectedValue(
      new Error(
        "An error occurred in InitiatePayment during creation of stripe payment intent: The provided key 'rk_test_hidden' does not have the required permissions for this endpoint."
      )
    )

    await expect(initPaymentSessionAction()).resolves.toEqual({
      success: false,
      error:
        "Payment setup is temporarily unavailable. Please contact support so we can complete your order.",
    })
  })

  it("sends province to Medusa shipping and billing addresses", async () => {
    await expect(
      setAddressesAction({
        email: "engineer@example.com",
        first_name: "Ada",
        last_name: "Lovelace",
        address_1: "99 Manual Road",
        address_2: "",
        city: "Hobart",
        province: "TAS",
        country_code: "au",
        postal_code: "7000",
        phone: ""
      })
    ).resolves.toMatchObject({ success: true })

    expect(mockUpdateCart).toHaveBeenCalledWith({
      cartId: "cart_123",
      data: expect.objectContaining({
        shipping_address: expect.objectContaining({ province: "TAS" }),
        billing_address: expect.objectContaining({ province: "TAS" })
      })
    })
  })

  it("sends a distinct billing address when checkout provides one", async () => {
    await expect(
      setAddressesAction({
        email: "engineer@example.com",
        first_name: "Ada",
        last_name: "Lovelace",
        address_1: "99 Shipping Road",
        address_2: "",
        city: "Hobart",
        province: "TAS",
        country_code: "au",
        postal_code: "7000",
        phone: "",
        billing_address: {
          first_name: "Grace",
          last_name: "Hopper",
          address_1: "12 Billing Street",
          address_2: "",
          city: "Melbourne",
          province: "VIC",
          country_code: "AU",
          postal_code: "3000",
          phone: "",
        },
      })
    ).resolves.toMatchObject({ success: true })

    expect(mockUpdateCart).toHaveBeenCalledWith({
      cartId: "cart_123",
      data: expect.objectContaining({
        shipping_address: expect.objectContaining({
          address_1: "99 Shipping Road",
          province: "TAS",
        }),
        billing_address: expect.objectContaining({
          address_1: "12 Billing Street",
          province: "VIC",
          country_code: "au",
        }),
      }),
    })
  })

  it("returns live Karrio shipping estimates as major-unit checkout amounts", async () => {
    mockGetShippingOptions.mockResolvedValue([
      {
        id: "ship_standard",
        name: "Karrio-Standard",
        description: "Economy",
        amount: 0,
        price_type: "calculated",
      },
    ])
    mockGetLiveShippingRates.mockResolvedValue({
      rates: [
        {
          id: "rat_standard",
          carrier: { id: "aramex-au", name: "Aramex", slug: "aramex" },
          service: "aramex_aunz_economy",
          serviceName: "Aramex Economy",
          totalCharge: 1591,
          currency: "AUD",
        },
      ],
    })

    await expect(getShippingOptionsAction()).resolves.toMatchObject({
      success: true,
      options: [
        {
          id: "ship_standard",
          amount: 15.91,
          name: "Aramex Economy",
        },
      ],
    })
  })

  it("keeps fixed delivery options when Karrio calculated rates return carrier errors", async () => {
    mockGetShippingOptions.mockResolvedValue([
      {
        id: "ship_karrio",
        name: "Karrio Calculated Shipping",
        description: "Live carrier rate",
        amount: null,
        price_type: "calculated",
      },
      {
        id: "ship_manual",
        name: "Manual Fulfillment",
        description: "Fallback manual postage",
        amount: 12.5,
        price_type: "flat",
      },
    ])
    mockGetLiveShippingRates.mockResolvedValue({
      rates: [],
      messages: [
        {
          carrier_id: "Aramex",
          carrier_name: "aramex_aunz",
          code: "SHIPPING_SDK_INTERNAL_ERROR",
          message: "'NoneType' object has no attribute 'sLACode'",
        },
      ],
    })
    mockCalculateShippingOption.mockRejectedValue(
      new Error("No Karrio rates are available for this address")
    )

    await expect(getShippingOptionsAction()).resolves.toEqual({
      success: true,
      options: [
        {
          id: "ship_manual",
          name: "Manual Fulfillment",
          description: "Fallback manual postage",
          amount: 12.5,
          price_type: "flat",
        },
      ],
    })
  })

  it("persists the selected carrier rate on the Medusa shipping method", async () => {
    mockGetShippingOptions.mockResolvedValue([
      {
        id: "ship_karrio",
        name: "Karrio Calculated Shipping",
        description: "Live carrier rate",
      },
    ])
    mockAddShippingMethod.mockResolvedValue({ id: "cart_123" })

    await expect(
      setShippingMethodAction("ship_karrio", {
        selected_rate_id: "rat_priority",
        service: "aramex_aunz_priority",
        service_name: "Aramex Priority",
        carrier_id: "aramex-au",
        carrier_name: "Aramex",
        ignored: "not persisted",
      })
    ).resolves.toMatchObject({ success: true })

    expect(mockAddShippingMethod).toHaveBeenCalledWith({
      cartId: "cart_123",
      optionId: "ship_karrio",
      data: {
        code: "ship_karrio",
        description: "Live carrier rate",
        name: "Aramex Priority",
        selected_rate_id: "rat_priority",
        service: "aramex_aunz_priority",
        service_name: "Aramex Priority",
        carrier_id: "aramex-au",
        carrier_name: "Aramex",
      },
    })
  })
})
