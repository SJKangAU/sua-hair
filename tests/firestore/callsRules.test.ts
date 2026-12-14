// calls/{id} holds a client's name and mobile number (DEC-079): any signed-in staff member may
// read it, only the functions write it, and the public sees nothing. `npm run test:rules`.
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import { assertFails, assertSucceeds, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { createTestEnv, ownerCtx, stylistCtx, unprovisionedCtx } from "./testEnv";

let env: RulesTestEnvironment;
beforeAll(async () => {
  env = await createTestEnv();
});
afterAll(async () => {
  await env.cleanup();
});
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    await ctx.firestore().doc("calls/c1").set({ status: "waiting", customerName: "Private Person", customerPhone: "0400000000" });
  });
});

const open = ["waiting", "claimed", "unreachable"];

describe("calls", () => {
  it("are read by the owner and by any stylist, including the list the screens use", async () => {
    for (const ctx of [ownerCtx(env), stylistCtx(env)]) {
      await assertSucceeds(ctx.firestore().doc("calls/c1").get());
      await assertSucceeds(ctx.firestore().collection("calls").where("status", "in", open).get());
    }
  });

  it("cannot be read by the public or by an account with no role", async () => {
    for (const ctx of [env.unauthenticatedContext(), unprovisionedCtx(env)]) {
      await assertFails(ctx.firestore().doc("calls/c1").get());
      await assertFails(ctx.firestore().collection("calls").get());
    }
  });

  it("cannot be written from any browser, not even the owner's", async () => {
    for (const ctx of [ownerCtx(env), stylistCtx(env), env.unauthenticatedContext()]) {
      const db = ctx.firestore();
      await assertFails(db.doc("calls/c2").set({ status: "waiting" }));
      await assertFails(db.doc("calls/c1").update({ status: "done" }));
      await assertFails(db.doc("calls/c1").delete());
    }
  });
});
