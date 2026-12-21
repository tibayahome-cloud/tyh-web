/**
 * Finding the right video consultation from what a caller says, not from the catalogue's own names.
 *
 * Staff type the caller's words ("my child is not eating"). Each word is matched against a service's name, specialty,
 * tags and description, and everyday words are widened to the clinical words the catalogue uses (child -> paediatric,
 * eating -> nutrition). Services that match more of what was said rank higher. A general doctor consultation is always
 * offered beside the matches, so finding nothing never means booking nothing.
 */

import type { FinderService } from "../../../../shared/libs/staffBooking";

export type { FinderService };

/** Everyday words a caller uses, and the words the catalogue uses for the same thing. */
export const EVERYDAY_WORDS: Record<string, string[]> = {
  child: ["paediatric", "paediatrics", "paediatrician", "children", "child", "growth", "development"],
  baby: ["paediatric", "paediatrics", "children", "child", "growth"],
  kid: ["paediatric", "paediatrics", "children", "child"],
  toddler: ["paediatric", "paediatrics", "children", "growth", "development"],
  son: ["paediatric", "children"],
  daughter: ["paediatric", "children"],
  eating: ["nutrition", "diet", "dietetics", "appetite", "growth", "digestive"],
  eat: ["nutrition", "diet", "appetite"],
  appetite: ["nutrition", "diet", "appetite"],
  food: ["nutrition", "diet", "dietetics"],
  weight: ["nutrition", "diet", "growth", "endocrinology"],
  stress: ["counselling", "mental", "psychology", "psychologist", "wellbeing"],
  sad: ["counselling", "mental", "psychology", "depression"],
  depressed: ["counselling", "mental", "psychiatric", "depression"],
  anxiety: ["counselling", "mental", "psychology", "anxiety"],
  worried: ["counselling", "mental", "anxiety"],
  sleep: ["counselling", "mental", "lifestyle", "wellness", "sleep"],
  sugar: ["diabetes", "endocrinology", "chronic"],
  diabetes: ["diabetes", "endocrinology", "chronic"],
  pressure: ["hypertension", "blood", "chronic", "heart"],
  bp: ["hypertension", "blood", "chronic"],
  period: ["gynaecology", "gynaecologist", "women"],
  periods: ["gynaecology", "gynaecologist", "women"],
  pregnant: ["antenatal", "pregnancy", "obstetrics", "women"],
  pregnancy: ["antenatal", "pregnancy", "obstetrics", "women"],
  delivery: ["post-delivery", "childbirth", "obstetrics"],
  rash: ["skin", "dermatology", "dermatologist"],
  itching: ["skin", "dermatology"],
  pimples: ["skin", "dermatology"],
  chest: ["heart", "cardiology", "cardiologist"],
  heart: ["heart", "cardiology", "cardiologist"],
  back: ["physiotherapy", "orthopaedic", "spine", "joint"],
  joint: ["orthopaedic", "joint", "physiotherapy", "bone"],
  knee: ["orthopaedic", "joint", "physiotherapy"],
  bone: ["orthopaedic", "bone", "injury"],
  injury: ["orthopaedic", "injury", "physiotherapy"],
  tummy: ["digestive", "gastroenterology", "stomach"],
  stomach: ["digestive", "gastroenterology", "stomach"],
  diarrhoea: ["digestive", "gastroenterology"],
  constipation: ["digestive", "gastroenterology", "piles"],
  ear: ["ear", "ent"],
  nose: ["nose", "ent"],
  throat: ["throat", "ent"],
  headache: ["neurology", "neurological", "doctor"],
  fits: ["neurology", "neurological"],
  kidney: ["kidney", "nephrology", "nephrologist"],
  urine: ["urology", "urinary", "kidney"],
  cancer: ["oncology", "oncologist", "cancer"],
  results: ["results", "report", "laboratory", "lab"],
  lab: ["laboratory", "lab", "results"],
  xray: ["imaging", "scan", "x-ray"],
  scan: ["imaging", "scan", "ultrasound"],
  medicine: ["medication", "prescription", "medicines"],
  drugs: ["medication", "prescription", "medicines"],
  prescription: ["prescription", "medication"],
  speech: ["speech", "language"],
  talking: ["speech", "language"],
  elderly: ["long-term", "home", "chronic", "care"],
  hospital: ["hospital", "referral", "facility"],
  operation: ["surgery", "surgical", "post-operative"],
  surgery: ["surgery", "surgical", "post-operative"],
  fever: ["doctor", "general", "illness"],
  cough: ["doctor", "general", "illness", "ent"],
  sick: ["doctor", "general", "illness"],
  unwell: ["doctor", "general", "illness"]
};

const IGNORED = new Set([
  "a", "an", "the", "my", "is", "are", "am", "i", "has", "have", "had", "not", "no", "with", "and", "or", "of", "to", "for",
  "in", "on", "at", "it", "he", "she", "they", "her", "his", "their", "me", "very", "well", "good", "bad", "since", "days",
  "day", "week", "weeks", "been", "be", "was", "about", "some", "want", "wants", "need", "needs", "see", "doctor"
]);

const words = (text: string) =>
  text
    .toLowerCase()
    .replace(/[’']/g, "")
    .split(/[^a-z0-9-]+/)
    .filter(Boolean);

/** Reduce simple plurals and endings so "children's", "eating" and "eats" meet "child", "eat". */
const stem = (word: string) => word.replace(/(ing|es|s)$/u, "") || word;

type Weighted = { field: string; weight: number };

const fieldsOf = (service: FinderService): Weighted[] => [
  { field: service.name.toLowerCase(), weight: 5 },
  { field: service.specialty.toLowerCase(), weight: 4 },
  { field: service.tags.join(" ").toLowerCase(), weight: 3 },
  { field: service.description.toLowerCase(), weight: 1 }
];

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The strongest field where a word starts with this term: "ear" finds "ear, nose" but not "heart". */
const hit = (fields: Weighted[], term: string) => {
  const root = stem(term);
  if (root.length < 2 || (root.length < 3 && !["bp", "ent"].includes(term))) return 0;
  const startOfWord = new RegExp(`(^|[^a-z])${escape(root)}`);
  return fields.reduce((best, { field, weight }) => (startOfWord.test(field) ? Math.max(best, weight) : best), 0);
};

/** Services that fit what the caller said, best first. Empty when nothing was typed or nothing fits. */
export const matchServices = (query: string, services: FinderService[], limit = 6): FinderService[] => {
  const said = words(query).filter((word) => !IGNORED.has(word));
  if (said.length === 0) return [];
  const scored = services
    .map((service) => {
      const fields = fieldsOf(service);
      let score = 0;
      let wordsMatched = 0;
      for (const word of said) {
        const direct = hit(fields, word);
        const widened = (EVERYDAY_WORDS[word] ?? EVERYDAY_WORDS[stem(word)] ?? []).reduce(
          (best, term) => Math.max(best, hit(fields, term) * 0.8),
          0
        );
        const best = Math.max(direct, widened);
        if (best > 0) wordsMatched += 1;
        score += best;
      }
      // A service matching more of what was said beats one matching a single word strongly.
      return { service, score: score + wordsMatched * 3 };
    })
    .filter(({ score }) => score > 3)
    .sort((a, b) => b.score - a.score || b.service.bookedLately - a.service.bookedLately || a.service.name.localeCompare(b.service.name));
  return scored.slice(0, limit).map(({ service }) => service);
};

/** The catalogue's group names, in the words staff would use on a call. */
const GROUP_LABELS: Record<string, { label: string; hint: string }> = {
  firstcare: { label: "General doctor", hint: "First visit, common illnesses" },
  "mental health": { label: "Mental health", hint: "Counselling, psychiatry" },
  specialistcare: { label: "Specialists", hint: "Children, women, heart, skin and more" },
  wellnesscare: { label: "Wellness and therapy", hint: "Nutrition, physio, speech" },
  careconnect: { label: "Tests, medicines and referrals", hint: "Lab results, prescriptions, hospitals" },
  continucare: { label: "Follow-ups and ongoing care", hint: "Chronic illness, after hospital" }
};

export const groupLabel = (name: string) => GROUP_LABELS[name.trim().toLowerCase()] ?? { label: name, hint: "" };
