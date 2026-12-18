// Shared utilities for 3D Byte Tech Store

// Basic types
export interface ApiResponse<T = any> {
  data: T
  status: number
  message?: string
}

export interface PaginatedResponse<T> extends ApiResponse<T[]> {
  pagination: {
    page: number
    limit: number
    offset: number
    total: number
    totalPages: number
  }
}

export interface StoreConfig {
  name: string
  description: string
  url: string
  currency: string
  supportedCountries: string[]
}

// API utilities
export class ApiClient {
  private baseUrl: string
  private defaultHeaders: Record<string, string>

  constructor(baseUrl: string, defaultHeaders: Record<string, string> = {}) {
    this.baseUrl = baseUrl.replace(/\/$/, '')
    this.defaultHeaders = {
      'Content-Type': 'application/json',
      ...defaultHeaders,
    }
  }

  private async request<T>(
    endpoint: string,
    options: RequestInit = {}
  ): Promise<ApiResponse<T>> {
    const url = `${this.baseUrl}${endpoint}`
    const headers = {
      ...this.defaultHeaders,
      ...options.headers,
    }

    try {
      const response = await fetch(url, {
        ...options,
        headers,
      })

      const data: unknown = await response.json()

      return {
        data: data as T,
        status: response.status,
        message: (data as any)?.message,
      }
    } catch (error) {
      throw new Error(`API request failed: ${error instanceof Error ? error.message : 'Unknown error'}`)
    }
  }

  async get<T>(endpoint: string): Promise<ApiResponse<T>> {
    return this.request<T>(endpoint, { method: 'GET' })
  }

  async post<T>(endpoint: string, data?: any): Promise<ApiResponse<T>> {
    return this.request<T>(endpoint, {
      method: 'POST',
      body: data ? JSON.stringify(data) : null,
    })
  }

  async put<T>(endpoint: string, data?: any): Promise<ApiResponse<T>> {
    return this.request<T>(endpoint, {
      method: 'PUT',
      body: data ? JSON.stringify(data) : null,
    })
  }

  async delete<T>(endpoint: string): Promise<ApiResponse<T>> {
    return this.request<T>(endpoint, { method: 'DELETE' })
  }
}

// Format utilities
export const formatPrice = (
  amount: number,
  currency = 'USD',
  locale = 'en-US'
): string => {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
  }).format(amount / 100) // Assuming amount is in cents
}

export const formatDate = (
  date: string | Date,
  locale = 'en-US'
): string => {
  const dateObj = typeof date === 'string' ? new Date(date) : date
  return dateObj.toLocaleDateString(locale)
}

export type SafePaymentMethodOrder = {
  payment_collections?: unknown
  payment_status?: unknown
  tracking_payment_method?: unknown
}

type SafeCardDetails = {
  brand?: unknown
  last4?: unknown
}

function humanizePaymentStatus(status: unknown) {
  if (typeof status !== 'string' || !status.trim()) return 'Payment status pending'

  return status
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
}

export function formatCardBrand(brand: string) {
  const normalizedBrand = brand.trim().toLowerCase()

  if (normalizedBrand === 'visa') return 'Visa'
  if (normalizedBrand === 'mastercard') return 'Mastercard'
  if (normalizedBrand === 'amex') return 'American Express'

  return normalizedBrand
    .split(/[\s_-]+/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function getNestedRecord(
  value: Record<string, unknown>,
  key: string
): Record<string, unknown> | null {
  const nestedValue = value[key]

  return isRecord(nestedValue) ? nestedValue : null
}

function getPaymentCard(payment: unknown): SafeCardDetails | null {
  if (!isRecord(payment)) {
    return null
  }

  const data = getNestedRecord(payment, 'data')
  if (!data) {
    return null
  }

  const paymentMethodDetails = getNestedRecord(data, 'payment_method_details')
  const paymentMethod = getNestedRecord(data, 'payment_method')
  const card =
    (paymentMethodDetails && getNestedRecord(paymentMethodDetails, 'card')) ||
    (paymentMethod && getNestedRecord(paymentMethod, 'card'))

  return card
}

function isStripePayment(payment: unknown) {
  if (!isRecord(payment)) {
    return false
  }

  const providerId = payment.provider_id

  return typeof providerId === 'string' && providerId.includes('stripe')
}

function formatSafeCardDetails(card: SafeCardDetails | null) {
  if (typeof card?.brand === 'string' && typeof card?.last4 === 'string') {
    return `${formatCardBrand(card.brand)} ending in ${card.last4}`
  }

  return null
}

export function getSafePaymentMethodDisplay(order: SafePaymentMethodOrder) {
  const trackingPaymentMethod = isRecord(order.tracking_payment_method)
    ? order.tracking_payment_method
    : null

  if (trackingPaymentMethod?.type === 'card') {
    const trackingCardDisplay = formatSafeCardDetails(trackingPaymentMethod)
    if (trackingCardDisplay) {
      return trackingCardDisplay
    }
  }

  const paymentCollections = Array.isArray(order.payment_collections)
    ? order.payment_collections
    : []
  const payments = paymentCollections.flatMap((collection) => {
    if (!isRecord(collection) || !Array.isArray(collection.payments)) {
      return []
    }

    return collection.payments
  })

  for (const payment of payments) {
    const cardDisplay = formatSafeCardDetails(getPaymentCard(payment))

    if (cardDisplay) {
      return cardDisplay
    }
  }

  if (payments.some(isStripePayment)) {
    return 'Card payment'
  }

  return humanizePaymentStatus(order.payment_status)
}

export const slugify = (text: string): string => {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9 -]/g, '')
    .replace(/[\s-]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

// Validation utilities
export const validateEmail = (email: string): boolean => {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
  return emailRegex.test(email)
}

export const validatePostalCode = (postalCode: string, country = 'US'): boolean => {
  const patterns: Record<string, RegExp> = {
    US: /^\d{5}(-\d{4})?$/,
    CA: /^[A-Z]\d[A-Z] \d[A-Z]\d$/,
    UK: /^[A-Z]{1,2}\d[A-Z\d]? \d[A-Z]{2}$/,
  }

  const pattern = patterns[country]
  if (!pattern) return true // Accept any format for unspecified countries

  return pattern.test(postalCode.toUpperCase())
}

// Storage utilities
type JsonStorage = {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

type GlobalWithBrowserStorage = typeof globalThis & {
  window?: {
    localStorage?: JsonStorage
  }
}

const getBrowserStorage = (): JsonStorage | null => {
  const browserWindow = (globalThis as GlobalWithBrowserStorage).window

  return browserWindow?.localStorage ?? null
}

export const storage = {
  get: <T>(key: string): T | null => {
    const browserStorage = getBrowserStorage()
    if (!browserStorage) return null

    try {
      const item = browserStorage.getItem(key)
      return item ? JSON.parse(item) : null
    } catch {
      return null
    }
  },

  set: <T>(key: string, value: T): void => {
    const browserStorage = getBrowserStorage()
    if (!browserStorage) return

    try {
      browserStorage.setItem(key, JSON.stringify(value))
    } catch {
      // Silently fail
    }
  },

  remove: (key: string): void => {
    const browserStorage = getBrowserStorage()
    if (!browserStorage) return

    browserStorage.removeItem(key)
  },
}

// Error utilities
export class AppError extends Error {
  constructor(
    message: string,
    public code: string = 'UNKNOWN_ERROR',
    public statusCode: number = 500
  ) {
    super(message)
    this.name = 'AppError'
  }
}

export const createError = (message: string, code?: string): AppError => {
  return new AppError(message, code)
}

// Keep this runtime entry point self-contained for Medusa's native Node loader.
export type PromotionLine = {
  discount_total?: unknown
  adjustments?: readonly {
    code?: string | null
    amount?: unknown
    is_tax_inclusive?: boolean | null
  }[] | null
  tax_lines?: readonly { rate?: unknown }[] | null
}

export type PromotionSavingsRow = {
  key: "filament-5" | "filament-10" | "other"
  label: string
  amount: number
}

type PromotionSavingsInput = {
  currencyCode: string
  discountTotal: number
  items?: readonly PromotionLine[] | null
  subtotal?: number
  shipping?: number | null
  total?: number
  creditTotal?: number
}

const getAmount = (value: unknown): number => {
  if (typeof value === "object" && value !== null) {
    if ("numeric" in value) return getAmount(value.numeric)
    if ("value" in value) return getAmount(value.value)
    if ("raw" in value) return getAmount(value.raw)
    return 0
  }

  if (typeof value !== "number" && typeof value !== "string") return 0
  const amount = Number(value)
  return Number.isFinite(amount) && amount > 0 ? amount : 0
}

const filamentTiers = [
  [5, "filament-5"],
  [10, "filament-10"],
] as const

// Use Medusa adjustments only; thresholds, offer configuration and coupon badges
// are not evidence that a price reduction was actually applied.
export function getPromotionSavingsRows({
  currencyCode,
  discountTotal,
  items,
  subtotal,
  shipping,
  total,
  creditTotal,
}: PromotionSavingsInput): PromotionSavingsRow[] {
  const precision = new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currencyCode,
  }).resolvedOptions().maximumFractionDigits ?? 2
  const factor = 10 ** precision
  const minor = (amount: number) =>
    Math.round(Number((amount * factor).toPrecision(15)))
  let discountMinor = minor(getAmount(discountTotal))
  if (!discountMinor) return []

  // Round against the actual total, not a separately calculated payable total.
  // A one-minor-unit presentation adjustment handles half-cent discounts where
  // the displayed item, shipping and total amounts round in opposite directions.
  if (
    subtotal !== undefined && Number.isFinite(subtotal) &&
    total !== undefined && Number.isFinite(total)
  ) {
    const reconciled = minor(subtotal) + minor(shipping ?? 0) -
      minor(creditTotal ?? 0) - minor(total)
    if (reconciled > 0 && Math.abs(reconciled - discountMinor) <= 1) {
      discountMinor = reconciled
    }
  }

  const bulk = new Map<number, number>()
  for (const item of items ?? []) {
    const adjustments = (item.adjustments ?? []).filter(adj => getAmount(adj.amount) > 0)
    const taxRate = (item.tax_lines ?? []).reduce(
      (sum, line) => sum + getAmount(line.rate), 0,
    ) / 100
    const gross = (adj: typeof adjustments[number]) =>
      getAmount(adj.amount) * (adj.is_tax_inclusive ? 1 : 1 + taxRate)
    const lineGross = adjustments.reduce((sum, adj) => sum + gross(adj), 0)
    if (!lineGross) continue
    // The stored gross reduction is authoritative when available (e.g. after
    // order returns); adjustment proportions only identify which promo owns it.
    const authoritative = item.discount_total == null
      ? lineGross
      : getAmount(item.discount_total)
    for (const [tier] of filamentTiers) {
      const tierGross = adjustments.reduce((sum, adj) =>
        adj.code === `FILAMENT-MIX-${tier}` ? sum + gross(adj) : sum, 0)
      if (tierGross > 0) {
        bulk.set(tier, (bulk.get(tier) ?? 0) + authoritative * tierGross / lineGross)
      }
    }
  }

  let remaining = discountMinor
  const rows: PromotionSavingsRow[] = []
  for (const [tier, key] of filamentTiers) {
    const amount = Math.min(remaining, minor(bulk.get(tier) ?? 0))
    if (amount <= 0) continue
    rows.push({ key, label: `${tier}-roll bulk discount`, amount: amount / factor })
    remaining -= amount
  }
  if (remaining > 0) {
    rows.push({
      key: "other",
      label: rows.length ? "Other discounts" : "Discount",
      amount: remaining / factor,
    })
  }
  return rows
}
