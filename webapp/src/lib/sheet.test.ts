import { describe, expect, it } from "vitest";
import { cellOf, parseCsv, readSheet } from "./sheet";

describe("spreadsheet files", () => {
  it("reads CSV with quotes, doubled quotes, line breaks in a cell and either separator", () => {
    expect(parseCsv('﻿Nama,Catatan\r\nBor,"kata ""bagus"", ya"\nLas,"dua\nbaris"\n')).toEqual([
      ["Nama", "Catatan"],
      ["Bor", 'kata "bagus", ya'],
      ["Las", "dua\nbaris"],
    ]);
    expect(parseCsv("Nama;Harga\nBor;1.000\n")).toEqual([
      ["Nama", "Harga"],
      ["Bor", "1.000"],
    ]);
  });

  it("reads a CSV file as titled rows, blank rows left out", async () => {
    const file = new File(["Nama,Tipe\nBor,product\n,\nLas,\n"], "kategori.csv", {
      type: "text/csv",
    });
    expect(await readSheet(file)).toEqual({
      headers: ["Nama", "Tipe"],
      rows: [
        { Nama: "Bor", Tipe: "product" },
        { Nama: "Las", Tipe: "" },
      ],
    });
  });

  it("keeps numbers and dates as cells, and writes nested data as text", () => {
    expect(cellOf(3)).toBe(3);
    expect(cellOf("")).toBeNull();
    expect(cellOf({ a: 1 })).toBe('{"a":1}');
  });
});
