import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ConsultationPresence } from "../ConsultationPresence";
import type { ConsultationPresence as Presence, ParticipantPresence } from "../../../../shared/libs/telemedicine";

const START = "2026-12-11T08:20:00.000Z"; // 11:20 in Nairobi
const at = (minutesAfterStart: number) => new Date(new Date(START).getTime() + minutesAfterStart * 60_000).getTime();

const side = (state: string, extra: Partial<ParticipantPresence> = {}): ParticipantPresence => ({
  state,
  joinedAt: null,
  lastSeenAt: null,
  leftAt: null,
  ...extra
});

const presence = (summary: string, client: ParticipantPresence, provider: ParticipantPresence, ended = false): Presence => ({
  sessionStatus: ended ? "ended" : "joined",
  ended,
  summary,
  client,
  provider
});

const show = (value: Presence, now = at(1), durationMinutes = 30) =>
  render(<ConsultationPresence presence={value} scheduledAt={START} durationMinutes={durationMinutes} timezone="Africa/Nairobi" now={now} />);

describe("ConsultationPresence", () => {
  it("says both are in the call, with when each joined", () => {
    show(
      presence(
        "both_in_call",
        side("in_call", { joinedAt: "2026-12-11T08:21:00.000Z" }),
        side("in_call", { joinedAt: "2026-12-11T08:19:00.000Z" })
      )
    );

    expect(screen.getByText("Both in the call")).toBeInTheDocument();
    expect(screen.getByText(/In the call · joined 11:21/)).toBeInTheDocument();
    expect(screen.getByText(/In the call · joined 11:19/)).toBeInTheDocument();
  });

  it("names who is missing", () => {
    show(presence("provider_only", side("not_joined"), side("in_call")));

    expect(screen.getByText("Only the provider is in the call")).toBeInTheDocument();
    expect(screen.getByText("Not joined yet")).toBeInTheDocument();
  });

  it("shows a hang-up with its time and a lost signal in words", () => {
    show(
      presence(
        "nobody",
        side("left", { joinedAt: "2026-12-11T08:21:00.000Z", leftAt: "2026-12-11T08:40:00.000Z" }),
        side("no_signal", { joinedAt: "2026-12-11T08:19:00.000Z" })
      )
    );

    expect(screen.getByText(/^Left at 11:40/)).toBeInTheDocument();
    expect(screen.getByText(/^Signal lost · joined 11:19.*did not hang up$/)).toBeInTheDocument();
  });

  it("flags an empty call five minutes after the start", () => {
    show(presence("nobody", side("not_joined"), side("not_joined")), at(2));
    expect(screen.getByText("Nobody in the call yet")).toBeInTheDocument();
  });

  it("says how late it is once the start has passed by five minutes", () => {
    show(presence("nobody", side("not_joined"), side("not_joined")), at(7));
    expect(screen.getByText("Nobody in the call · started 7 min ago")).toBeInTheDocument();
  });

  it("says when the slot ended, in hours or days, instead of counting minutes since the start", () => {
    show(presence("nobody", side("no_signal", { joinedAt: "2026-12-11T08:14:00.000Z" }), side("not_joined")), at(30 + 23 * 60 + 4));
    expect(screen.getByText("Slot ended 23 h ago · nobody in the call")).toBeInTheDocument();

    show(presence("nobody", side("not_joined"), side("not_joined")), at(60 + 3 * 24 * 60), 60);
    expect(screen.getByText("Slot ended 3 days ago · nobody in the call")).toBeInTheDocument();
  });

  it("says just now at the moment the slot ends", () => {
    show(presence("nobody", side("not_joined"), side("not_joined")), at(30));
    expect(screen.getByText("Slot ended just now · nobody in the call")).toBeInTheDocument();
  });

  it("says the call ended", () => {
    show(presence("ended", side("left"), side("left"), true), at(70));
    expect(screen.getByText("Call ended")).toBeInTheDocument();
  });

  it("does not break on a state or summary it does not know", () => {
    show(presence("something_new", side("ringing"), side("in_call")));
    expect(screen.getAllByText("Unknown")).toHaveLength(2);
  });

  it("leaves out a time it cannot read instead of printing a placeholder", () => {
    show(presence("client_only", side("in_call", { joinedAt: "not a time" }), side("not_joined")));
    expect(screen.getByText("In the call")).toBeInTheDocument();
    expect(screen.queryByText(/Not scheduled/)).not.toBeInTheDocument();
  });
});
