import { afterEach, describe, expect, it } from "vitest";
import { APP_NAME } from "@/lib/config";
import { applyBrand, fromPage, initialOf, rebrand, useBrand } from "./brand";

function page(content?: string): Document {
  const doc = document.implementation.createHTMLDocument("t");
  if (content !== undefined) {
    const meta = doc.createElement("meta");
    meta.name = "app-brand";
    meta.content = content;
    doc.head.appendChild(meta);
  }
  return doc;
}

afterEach(() => {
  useBrand.setState(fromPage(page()));
  document.title = "";
  for (const l of document.querySelectorAll('link[rel="icon"]')) l.remove();
});

describe("the brand a page was served with", () => {
  it("reads name, subtitle, logo and icon from the tag", () => {
    expect(
      fromPage(page('{"name":"Toko Maju","subtitle":" Tools ","logo":"/l.png","icon":"/i.png"}')),
    ).toEqual({
      name: "Toko Maju",
      subtitle: "Tools",
      logo: "/l.png",
      icon: "/i.png",
    });
  });

  it("uses the logo for the icon, never the icon for the logo", () => {
    expect(fromPage(page('{"name":"A","logo":"/l.png"}'))).toMatchObject({ icon: "/l.png" });
    // An icon standing in for the logo would leave the sign-in page without the owner's name.
    expect(fromPage(page('{"name":"A","icon":"/i.png"}'))).toMatchObject({
      logo: "",
      icon: "/i.png",
    });
  });

  it("carries the app name and no images without a tag", () => {
    expect(fromPage(page())).toEqual({ name: APP_NAME, subtitle: "", logo: "", icon: "" });
  });

  it("costs only the brand when the tag is malformed", () => {
    expect(fromPage(page("{not json"))).toEqual({
      name: APP_NAME,
      subtitle: "",
      logo: "",
      icon: "",
    });
  });
});

describe("rebranding", () => {
  it("changes the store, the tab title and the tab icon, keeping a subtitle it was not given", () => {
    useBrand.setState({ subtitle: "Tools" });
    rebrand({ name: "Warung Baru", icon: "/new.png" });
    expect(useBrand.getState()).toEqual({
      name: "Warung Baru",
      subtitle: "Tools",
      logo: "",
      icon: "/new.png",
    });
    expect(document.title).toBe("Warung Baru");
    expect(document.querySelector<HTMLLinkElement>('link[rel="icon"]')?.getAttribute("href")).toBe(
      "/new.png",
    );
  });

  it("falls back to the app name when the name is cleared", () => {
    rebrand({ name: "" });
    expect(useBrand.getState().name).toBe(APP_NAME);
  });

  it("leaves the tab icon alone when the brand has none", () => {
    applyBrand({ name: "X", subtitle: "", logo: "", icon: "" });
    expect(document.title).toBe("X");
    expect(document.querySelector('link[rel="icon"]')).toBeNull();
  });

  it("keeps the icon the page was given for an owner who has no picture of their own", () => {
    useBrand.setState({ logo: "", icon: "/letter.png" });

    rebrand({ name: "Acme", logo: null, icon: null });
    expect(useBrand.getState()).toMatchObject({ logo: "", icon: "/letter.png" });
  });

  it("drops a removed logo, so the owner's initial shows", () => {
    useBrand.setState({ logo: "/l.png", icon: "/l.png" });

    rebrand({ name: "Acme", logo: null, icon: null });
    expect(useBrand.getState()).toMatchObject({ logo: "", icon: "" });
  });

  it("takes a logo added later", () => {
    useBrand.setState({ logo: "", icon: "/letter.png" });

    rebrand({ name: "Acme", logo: "/l.png", icon: null });
    expect(useBrand.getState()).toMatchObject({ logo: "/l.png", icon: "/l.png" });
  });
});

describe("the initial of a name", () => {
  it.each([
    ["toko maju", "T"],
    ["99 Motor", "9"],
    ["🍰 Kue Bu Ani", "K"],
    ["★ aneka", "A"],
    ["  étoile", "É"],
    ["🍰", "🍰"],
    ["", "?"],
  ])("of %j is %j", (name, initial) => {
    expect(initialOf(name)).toBe(initial);
  });
});
