import { afterEach, describe, expect, it } from "vitest";
import { formChrome, setFormChrome } from "./formLayout";
import { listLook, setListLook } from "./listLook";
import { recordLook, setRecordLook } from "./recordLook";
import { pageNumbers } from "./usePager";

afterEach(() => {
  setListLook({});
  setFormChrome({});
  setRecordLook({});
});

describe("the looks a product can choose for the generic screens", () => {
  it("keep the skeleton's own look until a product chooses", () => {
    expect(listLook()).toEqual({
      listMenu: "toolbar",
      countLine: false,
      search: "compact",
      reload: true,
      controls: "buttons",
      rowActions: "menu",
      pagination: "pager",
      nextMove: "outline",
    });
    expect(formChrome()).toEqual({
      trail: false,
      saveAndAddAnother: false,
      plainSave: false,
      titleFromCreateLabel: false,
    });
    expect(recordLook()).toEqual({ layout: "sheet" });
  });

  it("take what a product names and keep the defaults for the rest", () => {
    setListLook({ rowActions: "icons", pagination: "numbered", filtersInToolbar: 1 });
    expect(listLook()).toMatchObject({
      rowActions: "icons",
      pagination: "numbered",
      filtersInToolbar: 1,
      listMenu: "toolbar",
      reload: true,
    });
    // A second choice starts from the defaults again, not from the last one.
    setListLook({ reload: false });
    expect(listLook().rowActions).toBe("menu");
    setFormChrome({ trail: true });
    expect(formChrome()).toMatchObject({ trail: true, plainSave: false });
    setRecordLook({ layout: "cards" });
    expect(recordLook().layout).toBe("cards");
  });
});

describe("the numbered footer's pages", () => {
  it("shows every page when there are seven or fewer", () => {
    expect(pageNumbers(1, 3)).toEqual([1, 2, 3]);
    expect(pageNumbers(4, 7)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("keeps the first, the last and the pages around the current one, with a gap between", () => {
    expect(pageNumbers(1, 14)).toEqual([1, 2, 3, 4, null, 14]);
    expect(pageNumbers(7, 14)).toEqual([1, null, 6, 7, 8, null, 14]);
    expect(pageNumbers(14, 14)).toEqual([1, null, 11, 12, 13, 14]);
  });
});
