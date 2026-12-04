import { expect, test } from "bun:test";
import { dragSelection, startDrag } from "./dragSelection";

const days = ["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05"];

test("dragging from an unselected day selects the run and dragging back gives the days up", () => {
  const drag = startDrag("2026-12-02", new Set(["2026-12-05"]));
  expect([...dragSelection({ ...drag, hover: "2026-12-04" }, days)].sort()).toEqual(["2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05"]);
  expect([...dragSelection({ ...drag, hover: "2026-12-03" }, days)].sort()).toEqual(["2026-12-02", "2026-12-03", "2026-12-05"]);
});

test("dragging from a selected day deselects the run", () => {
  const drag = startDrag("2026-12-04", new Set(days));
  expect([...dragSelection({ ...drag, hover: "2026-12-02" }, days)]).toEqual(["2026-12-01", "2026-12-05"]);
});
