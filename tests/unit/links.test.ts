import { describe, expect, it } from "vitest";
import { boardPathFromSearch, shareUrl } from "../../src/lib/links";

describe("share links", () => {
  it("points at the app root with the board in ?b=", () => {
    expect(shareUrl("https://hotragn.github.io", "/lodgic/", "qgxt3b76xe")).toBe("https://hotragn.github.io/lodgic/?b=qgxt3b76xe");
    expect(shareUrl("http://127.0.0.1:5173", "/", "abc123")).toBe("http://127.0.0.1:5173/?b=abc123");
  });

  it("turns a shared link back into the board path", () => {
    expect(boardPathFromSearch("?b=qgxt3b76xe", "/lodgic/")).toBe("/lodgic/b/qgxt3b76xe");
    expect(boardPathFromSearch("?b=abc123&utm_source=x", "/")).toBe("/b/abc123");
  });

  it("ignores missing or malformed slugs", () => {
    expect(boardPathFromSearch("", "/lodgic/")).toBeNull();
    expect(boardPathFromSearch("?b=", "/lodgic/")).toBeNull();
    expect(boardPathFromSearch("?b=../../evil", "/lodgic/")).toBeNull();
    expect(boardPathFromSearch("?b=%3Cscript%3E", "/")).toBeNull();
  });
});
