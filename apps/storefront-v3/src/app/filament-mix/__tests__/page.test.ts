import { permanentRedirect } from "next/navigation"
import FilamentMixPage from "../page"

jest.mock("next/navigation", () => ({ permanentRedirect: jest.fn() }))

test("moves legacy links into the normal filament category", () => {
  FilamentMixPage()
  expect(permanentRedirect).toHaveBeenCalledWith("/categories/filament#mix-and-match")
})
