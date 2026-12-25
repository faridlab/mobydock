import { MantineProvider } from "@mantine/core";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { BackButton } from "@/components/PageHeading";
import { Page } from "./Page";

afterEach(cleanup);

describe("a page's back button", () => {
  it("stands beside the title when the page is given one", () => {
    render(
      <MantineProvider>
        <Page
          title="Edit page"
          backButton={<BackButton label="Back to pages" onClick={() => {}} />}
        >
          <p>Body</p>
        </Page>
      </MantineProvider>,
    );
    expect(screen.getByRole("button", { name: "Back to pages" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Edit page" })).toBeTruthy();
  });
});
