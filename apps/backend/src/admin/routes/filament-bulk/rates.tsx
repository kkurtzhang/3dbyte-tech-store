import { Badge, Button, Container, Heading, Input, Label, Text, toast, usePrompt } from "@medusajs/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { makeRateDraft, parseRateDraft } from "../../lib/filament-bulk-rates";
import { responseStatus } from "../../lib/filament-bulk-selection";
import { getFilamentRates, ratesQuery, saveFilamentRates } from "./queries";
import type { FilamentRateConfig, FilamentRates } from "../../lib/filament-bulk-rates";

function RateEditor({ initial }: { initial: FilamentRateConfig }) {
  const client = useQueryClient();
  const prompt = usePrompt();
  const mutation = useMutation({ mutationFn: saveFilamentRates, retry: false });
  const [baseline, setBaseline] = useState(initial);
  const [draft, setDraft] = useState(() => initial.rates ? makeRateDraft(initial.rates) : { five: "", ten: "" });
  const [conflict, setConflict] = useState(false);
  const [error, setError] = useState("");
  const [reloading, setReloading] = useState(false);
  const pending = useRef(false);
  const rates = baseline.rates;
  const next = parseRateDraft(draft);
  const original = rates && makeRateDraft(rates);
  const dirty = !!original && (next
    ? next.five !== rates.five || next.ten !== rates.ten
    : draft.five !== original.five || draft.ten !== original.ten);
  const locked = mutation.isPending || reloading;
  const invalid = dirty && !next;

  useEffect(() => {
    if (!dirty) return;
    const confirmLeave = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", confirmLeave);
    return () => window.removeEventListener("beforeunload", confirmLeave);
  }, [dirty]);

  function receive(value: FilamentRateConfig) {
    setBaseline(value);
    if (value.rates) setDraft(makeRateDraft(value.rates));
    setConflict(false);
    setError("");
    client.setQueryData(ratesQuery, value);
  }

  async function save(expected: FilamentRates, changes: FilamentRates) {
    if (pending.current || locked || !dirty || conflict) return;
    pending.current = true;
    setError("");
    try {
      const updated = await mutation.mutateAsync({ rates: changes, expected });
      receive(updated);
      toast.success("Discount rates saved.");
    } catch (cause) {
      const status = responseStatus(cause);
      if (status === 409) {
        setConflict(true);
        setError("The saved rates changed or the promotions are no longer ready. Your edits are still here. Reload before saving again.");
      } else if (status === 400 || status === 422) {
        setError("These rates couldn’t be saved. Use positive percentages below 100%, with the 10-roll discount higher.");
      } else {
        setError("Couldn’t save discount rates. Your edits are still here.");
      }
    } finally {
      pending.current = false;
    }
  }

  async function reload() {
    if (pending.current || locked) return;
    pending.current = true;
    try {
      if (dirty && !(await prompt({
        title: "Discard unsaved rate changes?",
        description: "Reloading the saved rates replaces the edits in this panel only.",
        confirmText: "Reload saved rates",
        cancelText: "Keep editing",
      }))) return;
      setReloading(true);
      receive(await getFilamentRates());
    } catch {
      setError("Couldn’t reload the saved rates. Your edits are still here.");
    } finally {
      pending.current = false;
      setReloading(false);
    }
  }

  return (
    <>
      {rates ? (
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (next) void save(rates, next);
          }}
        >
          {!baseline.active && (
            <Text size="small" role="status" className="text-ui-fg-subtle">
              One or both promotions are inactive. Saving rates will not activate them.
            </Text>
          )}
          <Text size="small" id="filament-rate-rules" className="text-ui-fg-subtle">
            Use percentages above 0 and below 100, with no more than two decimal places. The 10-roll discount must be higher than the 5-roll discount.
          </Text>
          <div className="grid max-w-lg grid-cols-1 gap-3 sm:grid-cols-2">
            {(["five", "ten"] as const).map((tier) => {
              const quantity = tier === "five" ? 5 : 10;
              const field = `filament-rate-${quantity}`;
              return (
                <div key={tier} className="space-y-1">
                  <Label htmlFor={field}>{quantity}-roll discount (%)</Label>
                  <Input
                    id={field}
                    value={draft[tier]}
                    maxLength={5}
                    inputMode="decimal"
                    autoComplete="off"
                    disabled={locked}
                    aria-invalid={invalid || undefined}
                    aria-describedby="filament-rate-rules"
                    onChange={(event) => setDraft((previous) => ({ ...previous, [tier]: event.target.value }))}
                  />
                  <Text size="small" className="text-ui-fg-subtle">Saved: {rates[tier]}%</Text>
                </div>
              );
            })}
          </div>
          {dirty && next && (
            <Text size="small" role="status" className="text-ui-fg-subtle">
              After saving: {next.five}% off 5 rolls, {next.ten}% off 10 rolls.
            </Text>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="secondary" size="small" isLoading={reloading} disabled={locked} onClick={() => void reload()}>Reload saved rates</Button>
            <Button type="submit" size="small" isLoading={mutation.isPending} disabled={!dirty || !next || conflict || locked}>Save discount rates</Button>
            {dirty && <Badge size="small" color="orange">Unsaved rates</Badge>}
          </div>
        </form>
      ) : (
        <div className="space-y-2">
          <Text size="small" role="status" className="text-ui-fg-subtle">
            Rates aren’t available to edit. The existing 5-roll and 10-roll promotions must both be set up correctly in Promotions before you can edit here. No rates have changed.
          </Text>
          <Button type="button" variant="secondary" size="small" isLoading={reloading} disabled={locked} onClick={() => void reload()}>Reload saved rates</Button>
        </div>
      )}
      {error && <Text size="small" role="alert" className="text-ui-fg-error">{error}</Text>}
    </>
  );
}

export function DiscountRates() {
  const query = useQuery({ queryKey: ratesQuery, queryFn: getFilamentRates, staleTime: Infinity, retry: false });

  return (
    <Container className="space-y-3">
      <div className="space-y-1">
        <Heading level="h2">Mix &amp; Match discount rates</Heading>
        <Text size="small" className="text-ui-fg-subtle">
          Update the percentages for the existing 5- and 10-roll promotions. The roll quantities and eligible variants are unchanged.
        </Text>
      </div>
      {query.data ? <RateEditor initial={query.data} /> : query.isError ? (
        <div className="space-y-2">
          <Text size="small" role="alert">Couldn’t load the saved rates. Eligibility can still be edited above.</Text>
          <Button type="button" variant="secondary" size="small" isLoading={query.isFetching} onClick={() => void query.refetch()}>Retry rates</Button>
        </div>
      ) : <Text size="small" role="status">Loading saved rates…</Text>}
    </Container>
  );
}
