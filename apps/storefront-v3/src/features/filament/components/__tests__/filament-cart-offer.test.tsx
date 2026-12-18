import { act, render, screen } from "@testing-library/react"
import { loadCartFilamentOffer } from "@/app/actions/filament-catalogue"
import type { FilamentBulkOffer } from "@3dbyte-tech-store/shared-types"
import type { MedusaCart } from "@/lib/medusa/types"
import { FilamentCartOffer } from "../filament-cart-offer"

jest.mock("@/app/actions/filament-catalogue", () => ({ loadCartFilamentOffer: jest.fn() }))
jest.mock("../filament-cart-progress", () => ({
  FilamentCartProgress: ({ offer }: { offer: FilamentBulkOffer }) => <p>{offer.tiers[0]?.minimum}+ offer</p>,
}))

const aud = { region: { currency_code: "aud" }, items: [] } as unknown as MedusaCart
const nzd = { ...aud, region: { ...aud.region, currency_code: "nzd" } } as MedusaCart
const offer: FilamentBulkOffer = {
  product_ids: ["product"], variant_ids: ["variant"], tiers: [{ minimum: 5, discount_percent: 10 }],
}

test("loads on opening an Australian cart only and drops stale responses on close", async () => {
  let resolveOffer: (value: FilamentBulkOffer) => void = () => undefined
  jest.mocked(loadCartFilamentOffer)
    .mockImplementationOnce(() => new Promise(resolve => { resolveOffer = resolve }))
    .mockResolvedValueOnce(offer)
  const { rerender } = render(<FilamentCartOffer cart={nzd} enabled />)
  expect(loadCartFilamentOffer).not.toHaveBeenCalled()
  rerender(<FilamentCartOffer cart={aud} enabled={false} />)
  expect(loadCartFilamentOffer).not.toHaveBeenCalled()
  rerender(<FilamentCartOffer cart={aud} enabled />)
  expect(loadCartFilamentOffer).toHaveBeenCalledTimes(1)
  rerender(<FilamentCartOffer cart={aud} enabled={false} />)
  await act(async () => resolveOffer(offer))
  expect(screen.queryByText("5+ offer")).not.toBeInTheDocument()
  rerender(<FilamentCartOffer cart={aud} enabled />)
  expect(await screen.findByText("5+ offer")).toBeVisible()
  rerender(<FilamentCartOffer cart={nzd} enabled />)
  expect(screen.queryByText("5+ offer")).not.toBeInTheDocument()
})
