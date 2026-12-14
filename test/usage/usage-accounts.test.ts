import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { settingsAccount } from "../../src/spike/usage-dial-events.ts";
import { parseUsageList } from "../../src/usage/usage-model.ts";
import { usageAccounts, usageForAccount, usageItems } from "../../src/usage/usage-view.ts";

/** Synthetic values only: one source reporting two logins, and one more. */
const USAGE = {
  providers: [
    {
      providerId: "accounts",
      displayName: "Accounts (one@work.example)",
      status: "available",
      windows: [{ id: "five_hour", label: "5-hour", shortLabel: "5h", usedPct: 10 }],
    },
    {
      providerId: "accounts",
      displayName: "Accounts (two@home.example)",
      status: "available",
      balances: [{ id: "spend", label: "Spend", used: 3, unit: "usd" }],
    },
    {
      providerId: "claude",
      displayName: "Claude",
      status: "available",
      windows: [{ id: "weekly", label: "Weekly", usedPct: 20 }],
    },
  ],
};

describe("usage accounts", () => {
  const snapshot = parseUsageList(USAGE);
  assert.ok(snapshot);

  it("keeps each login of one provider ID and names it by its account", () => {
    assert.equal(snapshot.skipped, 0);
    assert.deepEqual(
      snapshot.providers.map((provider) => [provider.name, provider.account]),
      [
        ["Claude", undefined],
        ["home", "two@home.example"],
        ["work", "one@work.example"],
      ],
    );
  });

  it("lists the accounts and narrows a snapshot to one of them", () => {
    assert.deepEqual(
      usageAccounts(snapshot).map((option) => option.value),
      ["one@work.example", "two@home.example"],
    );
    const one = usageForAccount(snapshot, "two@home.example");
    assert.deepEqual(
      usageItems(one).map((item) => (item.kind === "entry" ? item.entry.label : item.kind)),
      ["Spend"],
    );
    assert.equal(usageItems(usageForAccount(snapshot, "gone@example")).length, 0);
    assert.equal(usageForAccount(snapshot, null), snapshot);
  });

  it("reads the saved account from the dial's settings", () => {
    assert.equal(settingsAccount({ account: " one@work.example " }), "one@work.example");
    assert.equal(settingsAccount({ account: "" }), null);
    assert.equal(settingsAccount({ account: 3 }), null);
    assert.equal(settingsAccount(undefined), null);
  });
});
