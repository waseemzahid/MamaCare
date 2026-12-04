// Labels and helpers for the family tree (Module B).

export const RELATIONS = [
  "husband", "wife", "father", "mother", "son", "daughter", "brother", "sister",
  "father_in_law", "mother_in_law", "son_in_law", "daughter_in_law",
  "grandfather", "grandmother", "grandson", "granddaughter", "other",
] as const;
export type Relation = (typeof RELATIONS)[number];

export const RELATION_LABEL: Record<Relation, string> = {
  husband: "Husband", wife: "Wife", father: "Father", mother: "Mother", son: "Son", daughter: "Daughter",
  brother: "Brother", sister: "Sister", father_in_law: "Father-in-law", mother_in_law: "Mother-in-law",
  son_in_law: "Son-in-law", daughter_in_law: "Daughter-in-law", grandfather: "Grandfather",
  grandmother: "Grandmother", grandson: "Grandson", granddaughter: "Granddaughter", other: "Relative",
};

export const RELATION_OPTIONS = RELATIONS.map((r) => ({ value: r, label: RELATION_LABEL[r] }));

type Sex = "female" | "male" | "other" | string;

/**
 * A row says "relative is the <relation> of person". Seen from the relative's
 * side, the person is the inverse relation (depends on the person's sex).
 */
export function inverseRelation(relation: Relation, personSex: Sex): Relation {
  const f = personSex === "female";
  const m = personSex === "male";
  switch (relation) {
    case "husband": return "wife";
    case "wife": return "husband";
    case "father": case "mother": return f ? "daughter" : m ? "son" : "other";
    case "son": case "daughter": return f ? "mother" : m ? "father" : "other";
    case "brother": case "sister": return f ? "sister" : m ? "brother" : "other";
    case "father_in_law": case "mother_in_law": return f ? "daughter_in_law" : m ? "son_in_law" : "other";
    case "son_in_law": case "daughter_in_law": return f ? "mother_in_law" : m ? "father_in_law" : "other";
    case "grandfather": case "grandmother": return f ? "granddaughter" : m ? "grandson" : "other";
    case "grandson": case "granddaughter": return f ? "grandmother" : m ? "grandfather" : "other";
    default: return "other";
  }
}

export type RelRow = { id: string; person_id: string; relative_id: string; relation: Relation };

/** How each other member is related to `me`, from the stored rows in either direction. */
export function relationsOf(meId: string, rows: RelRow[], sexById: Record<string, Sex>) {
  const out = new Map<string, { relation: Relation; linkId: string }>();
  for (const r of rows) {
    if (r.person_id === meId) out.set(r.relative_id, { relation: r.relation, linkId: r.id });
    else if (r.relative_id === meId) out.set(r.person_id, { relation: inverseRelation(r.relation, sexById[r.person_id]), linkId: r.id });
  }
  return out;
}

export const CONDITIONS = ["diabetes", "hypertension", "thyroid", "allergy", "surgery", "asthma", "heart_disease", "hepatitis", "other"] as const;
export const CONDITION_LABEL: Record<(typeof CONDITIONS)[number], string> = {
  diabetes: "Diabetes", hypertension: "High blood pressure", thyroid: "Thyroid", allergy: "Allergy",
  surgery: "Previous surgery", asthma: "Asthma", heart_disease: "Heart disease", hepatitis: "Hepatitis", other: "Other",
};
export const CONDITION_OPTIONS = CONDITIONS.map((c) => ({ value: c, label: CONDITION_LABEL[c] }));

export const CONSENT_SCOPES = ["appointments", "pregnancy_updates", "reports", "delivery_updates"] as const;
export type ConsentScope = (typeof CONSENT_SCOPES)[number];
export const CONSENT_LABEL: Record<ConsentScope, { title: string; text: string }> = {
  appointments: { title: "Appointments", text: "Reminders and visit times" },
  pregnancy_updates: { title: "Pregnancy updates", text: "Weekly guide and check-up results" },
  reports: { title: "Reports", text: "Lab and ultrasound reports" },
  delivery_updates: { title: "Delivery updates", text: "Live updates on the delivery day" },
};

export const THALASSEMIA_OPTIONS = [
  { value: "unknown", label: "Not tested" },
  { value: "normal", label: "Normal" },
  { value: "carrier", label: "Carrier (minor / trait)" },
  { value: "major", label: "Thalassemia major" },
];
export const THALASSEMIA_LABEL: Record<string, string> = Object.fromEntries(THALASSEMIA_OPTIONS.map((o) => [o.value, o.label]));
