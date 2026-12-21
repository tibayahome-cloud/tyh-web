import { api } from "./api";

// Where specialists are plentiful, thin or missing. Every number is worked out on the server, so this page
// never adds anything up itself.

export type CoverageLevel = "none" | "not_bookable" | "thin" | "ok";

export type CoverageSpecialty = {
  id: string;
  name: string;
  category_name: string;
  providers: number;
  bookable_clinicians: number;
  facilities_offering: number;
  facilities_without_clinician: number;
  bookings_30d: number;
  bookings_90d: number;
  // Null when there are no providers: "nobody to divide by" is a different answer from "no demand".
  bookings_90d_per_provider: number | null;
  waiting_for_clinician: number;
  level: CoverageLevel;
  // Each facility offering the specialty, with how many of its clinicians can be booked there. Older API versions
  // leave it out.
  facilities?: CoverageSpecialtyFacility[];
};

export type CoverageSpecialtyFacility = {
  facility_id: string;
  name: string;
  county: string | null;
  bookable_clinicians: number;
};

export type CoverageProviderStatus = "bookable" | "video_off" | "not_offered" | "no_specialty";

export type CoverageProvider = {
  id: string;
  name: string;
  facility_id: string;
  facility_name: string;
  county: string | null;
  video_on: boolean;
  status: CoverageProviderStatus;
  specialties: Array<{ id: string; name: string; bookable: boolean }>;
};

export type CoverageKind = "video" | "home";

export type CoverageGap = {
  facility_id: string;
  facility_name: string;
  county: string | null;
  service_id: string;
  service_name: string;
  kind: CoverageKind;
  specialty_id: string | null;
  specialty_name: string | null;
};

export type CoverageFacilityService = {
  service_id: string;
  name: string;
  kind: CoverageKind;
  specialty_id: string | null;
  specialty_name: string | null;
  providers: number;
};

export type CoverageFacility = {
  id: string;
  name: string;
  county: string | null;
  services: CoverageFacilityService[];
  services_offered: number;
  services_without_provider: number;
};

export type SpecialistCoverage = {
  generated_at: string;
  definitions: Record<string, string>;
  totals: {
    specialisations: number;
    specialisations_without_provider: number;
    specialisations_with_one_provider: number;
    // Older API versions leave it out.
    specialisations_not_bookable?: number;
    offered_without_provider: number;
    waiting_for_clinician: number;
  };
  offered_without_provider: CoverageGap[];
  specialisations: CoverageSpecialty[];
  facilities: CoverageFacility[];
  // Older API versions leave it out.
  providers?: CoverageProvider[];
};

export const specialistCoverageKey = ["admin", "specialist-coverage"] as const;

export const fetchSpecialistCoverage = async (): Promise<SpecialistCoverage> => {
  const response = await api.get<{ data: SpecialistCoverage }>("/admin/specialist-coverage");
  return response.data.data;
};
