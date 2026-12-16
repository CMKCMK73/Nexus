import test from "node:test";
import assert from "node:assert/strict";
import { driveReference, driveLinks, referenceCaption } from "../app/drive.ts";
test("Drive links validate the origin, path and identifier and discard redirects", () => {
  const link = "https://docs.google.com/document/d/abc-12";
  assert.equal(
    driveReference(link + "/edit?continue=https://example.test&resourcekey=abc")
      ?.href,
    link + "?resourcekey=abc",
  );
  for (const raw of [
    "http://docs.google.com/document/d/x",
    "https://docs.google.com.example.test/document/d/x",
    "https://evil@docs.google.com/document/d/x",
    link + "/../../redirect",
    link + "%2fredirect",
    link + "/export",
    "https://docs.google.com/drive/folders/id",
  ])
    assert.equal(driveReference(raw), null);
  assert.deepEqual(
    driveLinks(
      "[Text](" +
        link +
        "/edit) " +
        link +
        " https://drive.google.com/drive/u/1/folders/test.",
    ).map((l) => l.kind),
    ["Document", "Folder"],
  );
});

test("selections in the same file stay distinct and captions use message text", () => {
  const sheet = "https://docs.google.com/spreadsheets/d/one";
  const links = driveLinks(
    sheet + "/edit?gid=2 " + sheet + "/edit#gid=5&range=A1:B2",
  );
  assert.deepEqual(
    links.map((l) => l.href),
    [sheet + "#gid=2", sheet + "#gid=5&range=A1:B2"],
  );
  const slides = "https://docs.google.com/presentation/d/deck";
  assert.equal(
    driveReference(slides + "/edit#slide=id.g5")?.href,
    slides + "#slide=id.g5",
  );
  assert.equal(
    referenceCaption("**Practice** [Schedule](" + sheet + ") " + slides),
    "Practice Schedule",
  );
});
