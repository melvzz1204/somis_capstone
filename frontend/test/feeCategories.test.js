import test from "node:test";
import assert from "node:assert/strict";

import {
  buildFeeCategories,
  getProjectFeeCategory,
} from "../src/util/feeCategories.js";

test("fee categories come from the plan project Program / Service", () => {
  const categories = buildFeeCategories({
    projects: [
      { programService: "CICSSO Week", title: "Leadership Training" },
      { programService: "Community Outreach", title: "Coastal Cleanup" },
    ],
  });

  assert.deepEqual(categories, [
    { value: "CICSSO Week", label: "CICSSO Week" },
    { value: "Community Outreach", label: "Community Outreach" },
  ]);
});

test("duplicate Program / Service values are only listed once", () => {
  const categories = buildFeeCategories({
    projects: [
      { programService: "CICSSO Week", title: "Leadership Training" },
      { programService: "cicsso week", title: "Sports Fest" },
    ],
  });

  assert.equal(categories.length, 1);
  assert.equal(categories[0].value, "CICSSO Week");
});

test("a project without a Program / Service falls back to its title line", () => {
  const categories = buildFeeCategories({
    projects: [
      {
        programService: "",
        title: "Sports Development\nIntramurals 2027",
      },
      { programService: "", title: "" },
    ],
  });

  assert.deepEqual(categories, [
    { value: "Sports Development", label: "Sports Development" },
  ]);
});

test("one project exposes its fee category directly", () => {
  assert.equal(
    getProjectFeeCategory({
      programService: "CICSSO Week",
      title: "Leadership Training",
    }),
    "CICSSO Week",
  );
  assert.equal(
    getProjectFeeCategory({ programService: "", title: "Sports Fest\nDay 2" }),
    "Sports Fest",
  );
  assert.equal(getProjectFeeCategory(null), "");
});
