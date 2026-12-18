export type FilamentRates = { five: number; ten: number };

export type FilamentRateConfig = {
  rates: FilamentRates | null;
  active: boolean;
};

export type FilamentRateDraft = { five: string; ten: string };

export function makeRateDraft(rates: FilamentRates): FilamentRateDraft {
  return { five: String(rates.five), ten: String(rates.ten) };
}

export function parseRateDraft(draft: FilamentRateDraft): FilamentRates | undefined {
  const decimal = /^(?:[0-9]{1,2}(?:\.[0-9]{1,2})?|\.[0-9]{1,2})$/;
  const five = Number(draft.five);
  const ten = Number(draft.ten);
  if (!decimal.test(draft.five) || !decimal.test(draft.ten) || !(0 < five && five < ten && ten < 100)) return;
  return { five, ten };
}
