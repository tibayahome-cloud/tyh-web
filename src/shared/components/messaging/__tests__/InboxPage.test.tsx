/**
 * The Inbox for providers and clients: one header with the unread count, a searchable list, a visible New message
 * button, helpful empty states, and a new-conversation sheet that names people, services and days instead of ids.
 */

import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  threads: [] as unknown[],
  bookings: [] as unknown[],
  facility: [] as { id: string; name: string; role: "admin" }[],
  messages: [] as unknown[],
  create: vi.fn(),
  markRead: vi.fn(),
  /** What the server says about an existing conversation with a person (by person id). */
  serverThreads: {} as Record<string, string>,
  lookups: [] as string[]
}));

vi.mock("../../../hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "me" } }) }));
vi.mock("../../../hooks/useSocket", () => ({ useSocket: () => null }));
vi.mock("../../../hooks/useBookings", () => ({
  useBookingList: () => ({ data: { bookings: state.bookings }, isLoading: false })
}));
vi.mock("../../../hooks/useMessaging", () => ({
  messagingKeys: { messages: () => ["m"], threads: () => ["t"] },
  useThreads: () => ({
    data: { pages: [{ data: state.threads }] },
    isLoading: false,
    hasNextPage: false,
    fetchNextPage: vi.fn()
  }),
  useThreadMessages: () => ({ data: { pages: [{ data: state.messages }] }, isLoading: false, hasNextPage: false, fetchNextPage: vi.fn() }),
  useSendMessage: () => ({ mutate: vi.fn() }),
  useCreateThread: () => ({ mutateAsync: state.create, isPending: false }),
  useFacilityContacts: (enabled: boolean) => ({ data: enabled ? state.facility : undefined }),
  useMarkThreadRead: () => ({ mutate: state.markRead }),
  useThreadWithPerson: (personId: string, enabled: boolean) => {
    if (enabled && personId) state.lookups.push(personId);
    return { data: enabled && personId ? state.serverThreads[personId] ?? null : undefined, isFetching: false };
  }
}));
vi.mock("../../ToastProvider", () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock("../../AppLayout", () => ({ AppLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));

import { InboxPage } from "../InboxPage";

/** The people in the new-message list (the two toggle buttons above it are radios too). */
const personRadios = () => Array.from(document.querySelectorAll<HTMLInputElement>('input[name="conversation-person"]'));

const thread = (id: string, name: string, body: string, unread = 0) => ({
  id,
  title: null,
  participants: [{ userId: "me" }, { userId: `u-${id}`, user: { fullName: name } }],
  messages: [{ body, createdAt: new Date().toISOString(), senderUserId: `u-${id}`, deliveryStatus: "delivered" }],
  unreadCount: unread
});

const renderInbox = (path = "/pro/inbox", role: "provider" | "client" = "provider") =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <QueryClientProvider client={new QueryClient()}>
        <Routes>
          <Route path="/pro/inbox/:threadId?" element={<InboxPage role={role} basePath="/pro/inbox" />} />
        </Routes>
      </QueryClientProvider>
    </MemoryRouter>
  );

beforeEach(() => {
  state.threads = [];
  state.bookings = [];
  state.facility = [];
  state.messages = [];
  state.create.mockReset();
  state.markRead.mockReset();
  state.serverThreads = {};
  state.lookups = [];
});

describe("Inbox header", () => {
  it("has one title, the unread count, and a visible New message button", () => {
    state.threads = [thread("t1", "Amina Client", "Hello", 2), thread("t2", "John Doe", "Thanks", 1)];
    renderInbox();

    expect(screen.getAllByRole("heading", { name: "Inbox" })).toHaveLength(1);
    expect(screen.getByText("3 unread")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "New message" })).toBeVisible();
  });

  it("says you are up to date when nothing is unread", () => {
    state.threads = [thread("t1", "Amina Client", "Hello")];
    renderInbox();

    expect(screen.getByText("You are up to date")).toBeInTheDocument();
  });
});

describe("Inbox list", () => {
  it("shows each conversation with a name and the last message, and marks the open one", () => {
    state.threads = [thread("t1", "Amina Client", "See you at 3"), thread("t2", "John Doe", "Thanks")];
    renderInbox("/pro/inbox/t1");

    const list = screen.getByRole("list", { name: "Conversations" });
    expect(within(list).getByText("See you at 3")).toBeInTheDocument();
    expect(within(list).getByRole("button", { name: /Amina Client/ })).toHaveAttribute("aria-current", "true");
    expect(within(list).getByRole("button", { name: /John Doe/ })).not.toHaveAttribute("aria-current");
  });

  it("filters by name or message from the search box", () => {
    state.threads = [thread("t1", "Amina Client", "See you at 3"), thread("t2", "John Doe", "Thanks")];
    renderInbox();

    fireEvent.change(screen.getByLabelText("Search conversations"), { target: { value: "john" } });

    const list = screen.getByRole("list", { name: "Conversations" });
    expect(within(list).queryByText("Amina Client")).not.toBeInTheDocument();
    expect(within(list).getByText("John Doe")).toBeInTheDocument();
  });

  it("tells a provider with no conversations what appears here and offers the one action", () => {
    renderInbox();

    expect(screen.getByText(/Messages from clients with a booking appear here/)).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "New message" }).length).toBeGreaterThan(0);
  });

  it("says when a search finds nothing", () => {
    state.threads = [thread("t1", "Amina Client", "Hi")];
    renderInbox();

    fireEvent.change(screen.getByLabelText("Search conversations"), { target: { value: "zzz" } });

    expect(screen.getByText(/No conversation matches/)).toBeInTheDocument();
  });
});

describe("Opening a conversation", () => {
  it("marks it read, so the server clears its unread count and its bell item", () => {
    state.threads = [thread("t1", "Amina Client", "Hi", 2)];
    renderInbox("/pro/inbox/t1");

    expect(state.markRead).toHaveBeenCalledWith("t1");
  });

  it("does not mark anything read from the list alone", () => {
    state.threads = [thread("t1", "Amina Client", "Hi", 2)];
    renderInbox();

    expect(state.markRead).not.toHaveBeenCalled();
  });
});

describe("Inbox thread", () => {
  it("offers a way back to the list on a phone", () => {
    state.threads = [thread("t1", "Amina Client", "Hi")];
    renderInbox("/pro/inbox/t1");

    expect(screen.getByRole("button", { name: "Back to conversations" })).toBeInTheDocument();
    expect(screen.queryByText("Online")).not.toBeInTheDocument();
  });
});

describe("New message", () => {
  const bookings = [
    {
      id: "9255e426-1111-2222-3333-444444444444",
      scheduledAt: "2026-10-21T08:00:00Z",
      service: { name: "Wound dressing" },
      client: { id: "c1", fullName: "Amina Client" }
    }
  ];

  it("lists people with their service and day, never a booking id", () => {
    state.bookings = bookings;
    renderInbox();

    fireEvent.click(screen.getAllByRole("button", { name: "New message" })[0]);

    expect(screen.getByText("Amina Client")).toBeInTheDocument();
    expect(screen.getByText("Last: Wound dressing, 21 Oct")).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/9255e426|Booking: #/);
  });

  it("starts the conversation for the chosen booking", async () => {
    state.bookings = bookings;
    state.create.mockResolvedValue({ id: "new-thread" });
    renderInbox();
    fireEvent.click(screen.getAllByRole("button", { name: "New message" })[0]);

    expect(screen.getByRole("button", { name: "Start conversation" })).toBeDisabled();
    fireEvent.click(screen.getByRole("radio", { name: /Amina Client/ }));
    fireEvent.click(screen.getByRole("button", { name: "Start conversation" }));

    expect(state.create).toHaveBeenCalledWith(expect.objectContaining({ scope: "booking", bookingId: bookings[0].id }));
  });

  const booking = (id: string, clientId: string, name: string, when: string, service = "Counselling") => ({
    id,
    scheduledAt: when,
    service: { name: service },
    client: { id: clientId, fullName: name }
  });

  it("lists each person once, with their latest booking and how many they share", () => {
    state.bookings = [
      booking("b1", "c1", "Amina Client", "2026-09-04T08:00:00Z", "Review My Lab Results"),
      booking("b2", "c1", "Amina Client", "2026-10-14T08:00:00Z"),
      booking("b3", "c1", "Amina Client", "2026-10-17T08:00:00Z"),
      booking("b4", "c2", "John Doe", "2026-10-01T08:00:00Z")
    ];
    renderInbox();
    fireEvent.click(screen.getAllByRole("button", { name: "New message" })[0]);

    expect(personRadios()).toHaveLength(2);
    expect(screen.getByText("Last: Counselling, 17 Oct · 3 bookings together")).toBeInTheDocument();
    expect(screen.getByText("People you have a booking with.")).toBeInTheDocument();
  });

  it("starts the conversation on the latest booking with the person chosen", () => {
    state.bookings = [booking("old", "c1", "Amina Client", "2026-09-04T08:00:00Z"), booking("new", "c1", "Amina Client", "2026-10-17T08:00:00Z")];
    state.create.mockResolvedValue({ id: "new-thread" });
    renderInbox();
    fireEvent.click(screen.getAllByRole("button", { name: "New message" })[0]);

    fireEvent.click(screen.getByRole("radio", { name: /Amina Client/ }));
    fireEvent.click(screen.getByRole("button", { name: "Start conversation" }));

    expect(state.create).toHaveBeenCalledWith(expect.objectContaining({ scope: "booking", bookingId: "new" }));
  });

  it("adds a search once there are more than five people, and finds a person by name", () => {
    state.bookings = ["Ann", "Ben", "Cyd", "Dan", "Eve", "Fay"].map((name, i) => booking(`b${i}`, `c${i}`, `${name} Client`, `2026-10-0${i + 1}T08:00:00Z`));
    renderInbox();
    fireEvent.click(screen.getAllByRole("button", { name: "New message" })[0]);

    fireEvent.change(screen.getByRole("searchbox", { name: "Search clients" }), { target: { value: "dan" } });

    expect(personRadios()).toHaveLength(1);
    expect(screen.getByText("Dan Client")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search clients" }), { target: { value: "zzz" } });
    expect(screen.getByText(/No one matches/)).toBeInTheDocument();
  });

  it("puts people you already talk to first, marked, and opens that conversation instead of starting another", () => {
    state.threads = [
      {
        id: "t-john",
        title: null,
        participants: [{ userId: "me" }, { userId: "c2", user: { fullName: "John Doe" } }],
        messages: [{ body: "Thanks", createdAt: new Date().toISOString(), senderUserId: "c2", deliveryStatus: "delivered" }],
        unreadCount: 0
      }
    ];
    state.bookings = [booking("b1", "c1", "Amina Client", "2026-10-17T08:00:00Z"), booking("b2", "c2", "John Doe", "2026-10-01T08:00:00Z")];
    renderInbox();
    fireEvent.click(screen.getAllByRole("button", { name: "New message" })[0]);

    const rows = personRadios().map((radio) => radio.closest("label")?.textContent ?? "");
    expect(rows[0]).toContain("John Doe");
    expect(rows[0]).toContain("Continue conversation");
    expect(rows[1]).not.toContain("Continue conversation");

    fireEvent.click(screen.getByRole("radio", { name: /John Doe/ }));
    fireEvent.click(screen.getByRole("button", { name: "Open conversation" }));

    expect(state.create).not.toHaveBeenCalled();
  });

  it("finds an older conversation that is not on the loaded page and opens it instead of starting another", () => {
    // The inbox loads the newest 20 conversations; this one with Amina is older than that.
    state.serverThreads = { c1: "t-amina-old" };
    state.bookings = [booking("b1", "c1", "Amina Client", "2026-10-17T08:00:00Z")];
    renderInbox();
    fireEvent.click(screen.getAllByRole("button", { name: "New message" })[0]);

    fireEvent.click(screen.getByRole("radio", { name: /Amina Client/ }));

    expect(state.lookups).toContain("c1");
    fireEvent.click(screen.getByRole("button", { name: "Open conversation" }));
    expect(state.create).not.toHaveBeenCalled();
  });

  it("starts a new conversation when the server has none with that person", () => {
    state.bookings = [booking("b1", "c1", "Amina Client", "2026-10-17T08:00:00Z")];
    state.create.mockResolvedValue({ id: "new-thread" });
    renderInbox();
    fireEvent.click(screen.getAllByRole("button", { name: "New message" })[0]);

    fireEvent.click(screen.getByRole("radio", { name: /Amina Client/ }));
    fireEvent.click(screen.getByRole("button", { name: "Start conversation" }));

    expect(state.create).toHaveBeenCalledWith(expect.objectContaining({ scope: "booking", bookingId: "b1" }));
  });

  it("does not ask the server about someone already on the loaded page", () => {
    state.threads = [
      {
        id: "t-john",
        title: null,
        participants: [{ userId: "me" }, { userId: "c2", user: { fullName: "John Doe" } }],
        messages: [{ body: "Hi", createdAt: new Date().toISOString(), senderUserId: "c2", deliveryStatus: "delivered" }],
        unreadCount: 0
      }
    ];
    state.bookings = [booking("b2", "c2", "John Doe", "2026-10-01T08:00:00Z")];
    renderInbox();
    fireEvent.click(screen.getAllByRole("button", { name: "New message" })[0]);
    fireEvent.click(screen.getByRole("radio", { name: /John Doe/ }));

    expect(state.lookups).not.toContain("c2");
  });

  it("shows each person's initials, and says who is listed in one line", () => {
    state.bookings = [booking("b1", "c1", "Amina Client", "2026-10-17T08:00:00Z")];
    renderInbox();
    fireEvent.click(screen.getAllByRole("button", { name: "New message" })[0]);

    expect(screen.getByText("AC")).toBeInTheDocument();
    expect(screen.queryByText("Choose who to write to.")).not.toBeInTheDocument();
  });

  it("keeps Start conversation outside the scrolling list, so a long list never hides it", () => {
    state.bookings = ["Ann", "Ben", "Cyd", "Dan", "Eve", "Fay"].map((name, i) => booking(`b${i}`, `c${i}`, `${name} Client`, `2026-10-0${i + 1}T08:00:00Z`));
    renderInbox();
    fireEvent.click(screen.getAllByRole("button", { name: "New message" })[0]);

    const scroller = personRadios()[0].closest(".overflow-y-auto");
    expect(scroller).not.toBeNull();
    expect(scroller?.contains(screen.getByRole("button", { name: "Start conversation" }))).toBe(false);
  });

  it("explains when there is nobody to message yet", () => {
    renderInbox();
    fireEvent.click(screen.getAllByRole("button", { name: "New message" })[0]);

    expect(screen.getByText(/You have no bookings with clients yet/)).toBeInTheDocument();
  });
});

describe("New message to my facility", () => {
  const admin = { id: "fa-1", name: "Grace Admin", role: "admin" as const };
  const openNewMessage = () => fireEvent.click(screen.getAllByRole("button", { name: "New message" })[0]);

  it("lets a provider write to the admin of their facility, chosen for them when there is only one", () => {
    state.facility = [admin];
    state.create.mockResolvedValue({ id: "new-thread" });
    renderInbox();
    openNewMessage();

    fireEvent.click(screen.getByRole("radio", { name: "My facility" }));
    expect(screen.getByRole("radio", { name: /Grace Admin/ })).toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Start conversation" }));

    expect(state.create).toHaveBeenCalledWith(
      expect.objectContaining({ scope: "admin", participants: [{ userId: "fa-1", roleHint: "admin" }] })
    );
  });

  it("asks which admin when the facility has more than one", () => {
    state.facility = [admin, { id: "fa-2", name: "Peter Admin", role: "admin" }];
    renderInbox();
    openNewMessage();

    fireEvent.click(screen.getByRole("radio", { name: "My facility" }));

    expect(screen.getByRole("button", { name: "Start conversation" })).toBeDisabled();
    fireEvent.click(screen.getByRole("radio", { name: /Peter Admin/ }));
    expect(screen.getByRole("button", { name: "Start conversation" })).toBeEnabled();
  });

  it("opens the conversation already going with the admin instead of starting another", () => {
    state.facility = [admin];
    state.threads = [
      {
        id: "t-admin",
        title: null,
        participants: [{ userId: "me" }, { userId: "fa-1", user: { fullName: "Grace Admin" } }],
        messages: [],
        unreadCount: 0
      }
    ];
    renderInbox();
    openNewMessage();

    fireEvent.click(screen.getByRole("radio", { name: "My facility" }));
    fireEvent.click(screen.getByRole("button", { name: "Open conversation" }));

    expect(state.create).not.toHaveBeenCalled();
  });

  it("is not offered to a provider with no facility admin, or to a client", () => {
    renderInbox();
    openNewMessage();
    expect(screen.queryByRole("radio", { name: "My facility" })).not.toBeInTheDocument();
    cleanup();

    state.facility = [admin];
    renderInbox("/pro/inbox", "client");
    openNewMessage();
    expect(screen.queryByRole("radio", { name: "My facility" })).not.toBeInTheDocument();
  });
});

describe("like any chat app", () => {
  it("puts my messages on the right in colour and the other person's on the left", () => {
    state.threads = [thread("t1", "Linds Owens", "hello")];
    state.messages = [
      { id: "a", body: "Mine", createdAt: "2026-12-02T09:00:00Z", senderUserId: "me", deliveryStatus: "delivered" },
      { id: "b", body: "Theirs", createdAt: "2026-12-02T09:01:00Z", senderUserId: "u-t1", deliveryStatus: "delivered" }
    ];
    renderInbox("/pro/inbox/t1");
    const bubble = (text: string) => screen.getByText(text).closest("div[class*='max-w']") as HTMLElement;
    expect(bubble("Mine").className).toContain("self-end");
    expect(screen.getByText("Mine").className).toContain("bg-tiba-blue");
    expect(bubble("Theirs").className).toContain("self-start");
  });

  it("shows delivery ticks in the list only on a last message I sent", () => {
    const mine = { ...thread("t1", "Linds Owens", "I sent this"), messages: [{ body: "I sent this", createdAt: new Date().toISOString(), senderUserId: "me", deliveryStatus: "delivered" }] };
    state.threads = [mine, thread("t2", "Kevin Mwangi", "They sent this")];
    renderInbox();
    const row = (name: string) => screen.getByText(name).closest("button, a, li") as HTMLElement;
    expect(row("Linds Owens").querySelector("svg.lucide")).not.toBeNull();
    expect(row("Kevin Mwangi").querySelector("svg.lucide")).toBeNull();
  });
});
