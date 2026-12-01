const { estimateMaterials, loggedAgainst, overLogMessage } = require("../../utils/labourEstimate");

const cats = { c1: "Cement", s1: "Saria", b1: "Bricks" };
const categoryOf = (id) => cats[id];

describe("estimateMaterials", () => {
  test("sums cement bags and converts saria kg at 81 kg a unit", () => {
    const doc = { lines: [{ itemId: "c1", qty: 10 }, { itemId: "c1", qty: 5 }, { itemId: "s1", qty: 162 }, { itemId: "b1", qty: 900 }] };
    expect(estimateMaterials(doc, categoryOf)).toEqual({ cement: 15, sariaKg: 162, sariaUnits: 2 });
  });

  test("rounds saria units to two decimals and ignores other items", () => {
    const doc = { lines: [{ itemId: "s1", qty: 200 }, { itemId: "b1", qty: 50 }] };
    expect(estimateMaterials(doc, categoryOf).sariaUnits).toBe(2.47);
    expect(estimateMaterials(doc, categoryOf).cement).toBe(0);
  });
});

describe("loggedAgainst", () => {
  test("adds up earlier sessions", () => {
    expect(loggedAgainst([{ cementQty: 15, sariaQty: 0 }, { cementQty: 5, sariaQty: 1.5 }])).toEqual({ cement: 20, saria: 1.5 });
  });
  test("is zero with no sessions", () => {
    expect(loggedAgainst([])).toEqual({ cement: 0, saria: 0 });
  });
});

describe("overLogMessage", () => {
  const materials = { cement: 40, sariaKg: 0, sariaUnits: 0 };

  test("allows logging exactly what is left", () => {
    expect(overLogMessage(materials, { cement: 15, saria: 0 }, { cementQty: 25 })).toBe(null);
  });
  test("allows logging less than what is left (part done)", () => {
    expect(overLogMessage(materials, { cement: 0, saria: 0 }, { cementQty: 15 })).toBe(null);
  });
  test("rejects more cement than is left", () => {
    expect(overLogMessage(materials, { cement: 15, saria: 0 }, { cementQty: 26 })).toMatch(/Only 25 bag/);
  });
  test("rejects a second full log of the same estimate", () => {
    expect(overLogMessage(materials, { cement: 40, saria: 0 }, { cementQty: 40 })).toMatch(/Only 0 bag/);
  });
  test("rejects saria when the estimate has none", () => {
    expect(overLogMessage(materials, { cement: 0, saria: 0 }, { sariaQty: 1 })).toMatch(/saria/);
  });
  test("forgives a rounded-up saria quantity", () => {
    const m = { cement: 0, sariaKg: 200, sariaUnits: 2.47 };
    expect(overLogMessage(m, { cement: 0, saria: 0 }, { sariaQty: 2.5 })).toBe(null);
  });
});
