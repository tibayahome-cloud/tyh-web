/**
 * What staff have collected on the call so far. Kept in the tab's session storage, so a reload, a slow network or a
 * wrong click never makes the caller repeat themselves, and "start again with the same details" has something to start
 * from. Nothing here is a secret the caller has not just said out loud, and it goes when the tab closes.
 */

export type CallDraft = {
  phone: string;
  callerName: string;
  /** The person already on record for the number, as the caller confirmed it. */
  knownName: string | null;
  forSomeoneElse: boolean;
  patientName: string;
  patientAge: string;
  service: { id: string; name: string } | null;
  reason: string;
  facility: { id: string; name: string; facilityServiceId: string; priceCents: number; currency: string; timezone: string } | null;
  startAt: string | null;
  doctor: { id: string; name: string } | null;
  agreed: boolean;
};

export type BookedCall = {
  bookingId: string;
  holdId: string;
  draft: CallDraft;
};

export const emptyDraft = (): CallDraft => ({
  phone: "",
  callerName: "",
  knownName: null,
  forSomeoneElse: false,
  patientName: "",
  patientAge: "",
  service: null,
  reason: "",
  facility: null,
  startAt: null,
  doctor: null,
  agreed: false
});

const DRAFT_KEY = "tyh.bookForCaller.draft";
const bookedKey = (bookingId: string) => `tyh.bookForCaller.booked.${bookingId}`;

const read = <T,>(key: string): T | null => {
  try {
    const raw = window.sessionStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
};

const write = (key: string, value: unknown) => {
  try {
    if (value === null) window.sessionStorage.removeItem(key);
    else window.sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage can be unavailable (private mode, full); the page still works, it just cannot survive a reload.
  }
};

export const loadDraft = (): CallDraft | null => read<CallDraft>(DRAFT_KEY);
export const saveDraft = (draft: CallDraft | null) => write(DRAFT_KEY, draft);
export const loadBooked = (bookingId: string): BookedCall | null => read<BookedCall>(bookedKey(bookingId));
export const saveBooked = (booked: BookedCall) => write(bookedKey(booked.bookingId), booked);

/** For "start again with the same details": keep who and what, drop the time, the doctor and the agreement. */
export const keepWhoAndWhat = (draft: CallDraft): CallDraft => ({ ...draft, startAt: null, doctor: null, agreed: false });

export const money = (cents: number, currency: string) => `${currency} ${Math.round(cents / 100).toLocaleString("en-US")}`;

/** +254722000111 -> 0722 000 111: the way a person reads a number back on the phone. */
export const localNumber = (phone: string | null | undefined) => {
  const match = (phone ?? "").replace(/[\s-]/g, "").match(/^(?:\+?254|0)([17]\d{2})(\d{3})(\d{3})$/);
  return match ? `0${match[1]} ${match[2]} ${match[3]}` : phone ?? "";
};
