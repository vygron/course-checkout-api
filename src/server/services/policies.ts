import type { BrandId } from "../../config/brands.ts";
import { GAP, POLICIES, policyKinds, type PolicyKind } from "../../shared/policies.ts";
import { query } from "../db/client.ts";
import { UserError } from "../errors.ts";

export type Policy = { kind: PolicyKind; text: string; live: boolean; updated: string };

export async function policiesOf(brand: BrandId): Promise<Policy[]> {
  const rows = await query<{ kind: PolicyKind; text: string; live: boolean; updated_at: Date }>("select kind, text, live, updated_at from shop.policies where brand = $1", [brand]);
  return policyKinds.flatMap((kind) => rows.filter((r) => r.kind === kind).map((r) => ({ kind, text: r.text, live: r.live, updated: new Date(r.updated_at).toISOString() })));
}

export async function savePolicy(brand: BrandId, kind: string, text: string, live: boolean) {
  if (!Object.hasOwn(POLICIES, kind)) throw new UserError("Unknown page.");
  if (live && !text) throw new UserError("Please add the text first.");
  const gap = live && text.match(GAP);
  if (gap) throw new UserError(`Please fill in ${gap[0]} before showing this page, or untick “Show on the website” to save it as a draft.`);
  await query(
    `insert into shop.policies (brand, kind, text, live) values ($1, $2, $3, $4)
     on conflict (brand, kind) do update set text = excluded.text, live = excluded.live,
       updated_at = case when shop.policies.text = excluded.text then shop.policies.updated_at else now() end`,
    [brand, kind, text, live],
  );
}
