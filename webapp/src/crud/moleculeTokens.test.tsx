import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render } from "@testing-library/react";
import { useForm } from "react-hook-form";
import { afterEach, describe, expect, it } from "vitest";
import { AppDatesProvider } from "@/components/AppDatesProvider";
import { listing } from "@/test/fixtures";
import {
  drawsAsFieldsInline,
  editsInline,
  MOLECULE_TOKEN_NAMES,
  resolveMoleculeToken,
} from "./moleculeTokens";
import type { AnyResourceDescriptor } from "./types";

afterEach(cleanup);

/** A molecule as the form draws it for a group none of whose slots could be bound. */
function Unbound({ token }: { token: string }) {
  const { control } = useForm();
  const Molecule = resolveMoleculeToken(token);
  if (!Molecule) return null;
  return (
    <Molecule
      control={control}
      bind={{}}
      fields={[]}
      metas={{}}
      descriptor={listing as unknown as AnyResourceDescriptor}
    />
  );
}

describe("the molecule catalogue", () => {
  it.each(MOLECULE_TOKEN_NAMES)("%s draws no input for a slot nothing is bound to", (token) => {
    const view = render(
      <QueryClientProvider client={new QueryClient()}>
        <MantineProvider env="test">
          <AppDatesProvider>
            <Unbound token={token} />
          </AppDatesProvider>
        </MantineProvider>
      </QueryClientProvider>,
    );
    expect(view.container.querySelectorAll("input, textarea, select")).toHaveLength(0);
  });

  it("answers nothing for a token it does not hold", () => {
    expect(resolveMoleculeToken("no-such-molecule")).toBeUndefined();
    expect(resolveMoleculeToken(undefined)).toBeUndefined();
  });

  // A name misspelt in either set fails silently: the group is drawn greyed out, or loses its way to save.
  it("reads these groups as plain fields on a record screen", () => {
    expect(MOLECULE_TOKEN_NAMES.filter(drawsAsFieldsInline).sort()).toEqual([
      "address",
      "bank-account",
      "contact-channel",
      "early-discount",
      "org-assignment",
      "period-key",
      "person-identity",
      "tax-identity-id",
    ]);
  });

  it("lets only the map pin edit in place as a molecule", () => {
    expect(MOLECULE_TOKEN_NAMES.filter(editsInline)).toEqual(["geo-pin"]);
  });
});
