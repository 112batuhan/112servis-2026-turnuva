import { describe, expect, it } from "vitest";
import { type BBNode, headingsOf, parseBBCode, safeUrl, shownChildren, textOf } from "./bbcode";

// The rules page renders this tree as React elements; what's checked here is what keeps the
// text from getting anything but plain links and images through.

describe("safeUrl", () => {
  it("lets web addresses through", () => {
    expect(safeUrl("https://osu.ppy.sh/")).toBe("https://osu.ppy.sh/");
    expect(safeUrl("  http://example.com/a?b=c ")).toBe("http://example.com/a?b=c");
  });

  it("refuses scripts, data and anything relative", () => {
    expect(safeUrl("javascript:alert(1)")).toBeNull();
    expect(safeUrl("JaVaScRiPt:alert(1)")).toBeNull();
    expect(safeUrl(" javascript:alert(1)", true)).toBeNull();
    expect(safeUrl("data:image/png;base64,AAAA")).toBeNull();
    expect(safeUrl("data:text/html,<script>alert(1)</script>")).toBeNull();
    expect(safeUrl("vbscript:msgbox")).toBeNull();
    expect(safeUrl("/relative/path")).toBeNull();
    expect(safeUrl("//evil.example")).toBeNull();
  });

  it("allows mail only where asked (links, not images)", () => {
    expect(safeUrl("mailto:a@b.c")).toBeNull();
    expect(safeUrl("mailto:a@b.c", true)).toBe("mailto:a@b.c");
  });
});

describe("parseBBCode", () => {
  it("nests known tags", () => {
    expect(parseBBCode("[b]bold [i]both[/i][/b]")).toEqual([
      {
        type: "tag",
        name: "b",
        arg: null,
        children: [
          { type: "text", text: "bold " },
          { type: "tag", name: "i", arg: null, children: [{ type: "text", text: "both" }] },
        ],
      },
    ]);
  });

  it("keeps a tag's argument, a link's target included, for the renderer to check", () => {
    const [node] = parseBBCode("[url=javascript:alert(1)]click[/url]");
    expect(node).toMatchObject({ type: "tag", name: "url", arg: "javascript:alert(1)" });
  });

  it("takes an image's address as it is, unparsed", () => {
    const nodes = parseBBCode("[img]data:image/png;base64,[b]x[/b][/img]");
    expect(nodes[0]).toMatchObject({ type: "tag", name: "img" });
    expect(textOf(nodes)).toBe("data:image/png;base64,[b]x[/b]");
  });

  it("leaves unknown tags and stray closing tags as text, and markup as text", () => {
    expect(textOf(parseBBCode("[script]x[/script] [/b] <img onerror=alert(1)>"))).toBe(
      "[script]x[/script] [/b] <img onerror=alert(1)>",
    );
    for (const node of parseBBCode("<b>hi</b>")) expect(node.type).toBe("text");
  });
});

describe("headingsOf", () => {
  it("gives each heading an ASCII anchor, numbering repeats", () => {
    expect(
      headingsOf(
        parseBBCode(
          "[heading]Genel Kurallar[/heading][heading]Şikâyet & İtiraz[/heading][heading]Genel Kurallar[/heading]",
        ),
      ),
    ).toEqual([
      { id: "genel-kurallar", title: "Genel Kurallar" },
      { id: "sikayet-itiraz", title: "Şikâyet & İtiraz" },
      { id: "genel-kurallar-2", title: "Genel Kurallar" },
    ]);
  });
});

/** A table's rows as the renderer sees them: each row's cells as [tag, text]. */
function tableOf(nodes: BBNode[]): [string, string][][] {
  const table = nodes.find((n) => n.type === "tag" && n.name === "table");
  if (table?.type !== "tag") throw new Error("no table");
  return shownChildren(table).map((row) =>
    row.type === "tag"
      ? shownChildren(row).map((cell) => [
          cell.type === "tag" ? cell.name : "text",
          textOf([cell]).trim(),
        ])
      : [],
  );
}

describe("tables", () => {
  it("reads rows and cells, closed or not", () => {
    const closed = parseBBCode(
      "[table]\n[tr][th]Aşama[/th][th]Best of[/th][/tr]\n[tr][td]Ro16[/td][td]bo9[/td][/tr]\n[/table]",
    );
    const open = parseBBCode("[table]\n[tr][th]Aşama[th]Best of\n[tr][td]Ro16[td]bo9\n[/table]");
    const rows = [
      [
        ["th", "Aşama"],
        ["th", "Best of"],
      ],
      [
        ["td", "Ro16"],
        ["td", "bo9"],
      ],
    ];
    expect(tableOf(closed)).toEqual(rows);
    expect(tableOf(open)).toEqual(rows);
  });

  it("starts a row for a cell typed straight into the table", () => {
    expect(tableOf(parseBBCode("[table][td]a[td]b[/table]"))).toEqual([
      [
        ["td", "a"],
        ["td", "b"],
      ],
    ]);
  });

  it("keeps a table in a cell to itself", () => {
    const nodes = parseBBCode(
      "[table][tr][td][table][tr][td]in[/td][/tr][/table]out[/td][/tr][/table]",
    );
    expect(tableOf(nodes)).toEqual([[["td", "inout"]]]);
  });

  it("leaves rows and cells outside a table as text", () => {
    expect(textOf(parseBBCode("[tr][td]x[/td][/tr]"))).toBe("[tr][td]x[/td][/tr]");
    for (const node of parseBBCode("[tr][td]x")) expect(node.type).toBe("text");
  });

  it("formats cells like any other text", () => {
    const [table] = parseBBCode("[table][tr][td][b]bo9[/b][/td][/tr][/table]");
    expect(table).toMatchObject({
      name: "table",
      children: [{ name: "tr", children: [{ name: "td", children: [{ name: "b" }] }] }],
    });
  });

  it("gives anchors only to the headings a table shows", () => {
    expect(
      headingsOf(
        parseBBCode(
          "[table][heading]Gizli[/heading][tr][td][heading]Hücre[/heading][/td][/tr][/table]",
        ),
      ),
    ).toEqual([{ id: "hucre", title: "Hücre" }]);
  });
});
