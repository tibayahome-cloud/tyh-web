/** Matching a caller's own words to the right video consultation. */
import { describe, expect, it } from "vitest";

import type { FinderService } from "../../../../../shared/libs/staffBooking";
import { groupLabel, matchServices } from "../serviceFinder";

const svc = (name: string, specialty: string, description = "", tags: string[] = []): FinderService => ({
  id: name,
  name,
  description,
  tags,
  specialtyId: specialty,
  specialty,
  categoryId: null,
  fromPriceCents: 100000,
  currency: "KES",
  bookedLately: 0
});

const catalogue = [
  svc("Child Growth and Development Review", "Paediatrics", "A child-focused review of growth, development, nutrition."),
  svc("Children's Health Consultation", "Paediatrics", "Common childhood illnesses."),
  svc("Nutrition Assessment", "Nutrition and Dietetics", "Your diet and nutrition."),
  svc("Oncology Treatment review", "Oncology", "How cancer treatment is going."),
  svc("Ear, Nose and Throat Clinical Consultation", "ENT", "Ear, nose or throat symptoms."),
  svc("Heart Test Report Review", "Cardiology", "An existing heart test report."),
  svc("Counselling and Mental Health Support", "Psychology and Counselling", "Stress, worry and low mood."),
  svc("Diabetes and Hypertension Review", "Internal Medicine", "Diabetes or high blood pressure."),
  svc("Antenatal Consultation", "Obstetrics and Gynaecology", "Pregnancy questions.")
];

const names = (query: string) => matchServices(query, catalogue).map((service) => service.name);

describe("matching what a caller says", () => {
  it("understands everyday words: a child not eating is paediatrics and nutrition", () => {
    const found = names("my child is not eating");
    expect(found[0]).toBe("Child Growth and Development Review");
    expect(found).toContain("Nutrition Assessment");
    expect(found).not.toContain("Oncology Treatment review");
  });

  it("matches the start of words only, so ear is not heart and eat is not treatment", () => {
    expect(names("ear pain")).toEqual(["Ear, Nose and Throat Clinical Consultation"]);
  });

  it.each([
    ["stressed and can't sleep", "Counselling and Mental Health Support"],
    ["her sugar is high", "Diabetes and Hypertension Review"],
    ["pressure", "Diabetes and Hypertension Review"],
    ["she is pregnant", "Antenatal Consultation"],
    ["chest pain", "Heart Test Report Review"]
  ])("%s -> %s", (query, expected) => {
    expect(names(query)[0]).toBe(expected);
  });

  it("finds nothing for nothing, and for words it does not know", () => {
    expect(names("")).toEqual([]);
    expect(names("my is the")).toEqual([]);
    expect(names("zzzz")).toEqual([]);
  });
});

describe("group names in plain words", () => {
  it("names the catalogue's groups the way staff would say them", () => {
    expect(groupLabel("SpecialistCare").label).toBe("Specialists");
    expect(groupLabel("ContinuCare").label).toBe("Follow-ups and ongoing care");
    expect(groupLabel("Something New").label).toBe("Something New");
  });
});
