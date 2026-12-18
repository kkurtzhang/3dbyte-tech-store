import { makeRateDraft, parseRateDraft } from "../filament-bulk-rates";

describe("filament discount rate draft", () => {
  it("reflects saved rates and parses explicit two-decimal percentages", () => {
    expect(makeRateDraft({ five: 10.5, ten: 20.25 })).toEqual({ five: "10.5", ten: "20.25" });
    expect(parseRateDraft({ five: ".5", ten: "99.99" })).toEqual({ five: 0.5, ten: 99.99 });
  });

  test.each([
    ["", "20"],
    ["10", ""],
    ["0", "20"],
    ["10", "100"],
    ["20", "20"],
    ["25", "20"],
    ["1e1", "20"],
    ["-1", "20"],
    ["10.125", "20"],
    [" 10", "20"],
  ])("rejects invalid pair %s and %s", (five, ten) => {
    expect(parseRateDraft({ five, ten })).toBeUndefined();
  });
});
