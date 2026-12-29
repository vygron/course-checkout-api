import type { Settings } from "../../../shared/types.ts";

/** Starting values. The shipping price is a PLACEHOLDER until the client confirms it at /admin/settings. */
export const defaultSettings: Settings = { shippingFee: 80, rainbowInvitationVideo: "" };
