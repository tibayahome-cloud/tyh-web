/**
 * Adding services to a facility: one or several at once, each added on its own, never by replacing the facility's whole
 * list. One existing offering whose service was switched off in the catalogue used to make every addition fail.
 */
import { describe, expect, it, vi } from "vitest";

import { addFacilityServicesOneByOne } from "../FacilityWorkspacePage";

type Row = Parameters<typeof addFacilityServicesOneByOne>[0][number];

const row = (serviceId: string, name: string): Row =>
  ({
    serviceId,
    name,
    remoteCapable: true,
    isTelemedicine: true,
    price: "800",
    duration: "30",
    active: true,
    isEmergencyCapable: false,
    deliveryMode: "remote"
  }) as unknown as Row;

describe("adding services to a facility", () => {
  it("adds a single service", async () => {
    const create = vi.fn().mockResolvedValue({});

    const result = await addFacilityServicesOneByOne([row("s1", "First Video Doctor Consultation")], create);

    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][0]).toEqual(expect.objectContaining({ serviceId: "s1" }));
    expect(result).toEqual({ added: ["First Video Doctor Consultation"], failed: [] });
  });

  it("adds several, each on its own request, and sends only the new ones", async () => {
    const create = vi.fn().mockResolvedValue({});

    await addFacilityServicesOneByOne([row("s1", "Review My Lab Results"), row("s2", "First Video Doctor Consultation")], create);

    expect(create.mock.calls.map(([input]) => input.serviceId)).toEqual(["s1", "s2"]);
  });

  it("keeps the ones that worked when one fails, and names the one that did not", async () => {
    const create = vi
      .fn()
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce({ isAxiosError: true, response: { status: 400, data: { error: { message: "service_id does not reference an active global catalog service" } } } });

    const result = await addFacilityServicesOneByOne([row("s1", "Review My Lab Results"), row("s2", "Old Service")], create);

    expect(result.added).toEqual(["Review My Lab Results"]);
    expect(result.failed).toEqual([{ name: "Old Service", reason: expect.stringContaining("active global catalog") }]);
  });
});
