import { isRecord } from "../paseo/unknown-value.ts";
import type { UsageDialHandle, UsageDials } from "./usage-dial.ts";

/**
 * The Usage dial's SDK events (M11b2b3), moved from plugin.ts unchanged:
 * the shutdown guard on appear, and switching the usage poller on while a
 * Usage dial is visible. The existing UsageDials keeps the dials and their
 * strips, and the existing UsagePoller its polling policy; this only
 * orchestrates the events. The SDK action class only checks the SDK kind
 * (isDial) and calls it. Nothing here imports the Stream Deck SDK.
 */

/** The Account setting's value for every account. */
export const ALL_ACCOUNTS = "";
const MAX_ACCOUNT = 200;

/** The dial's action settings as Stream Deck stores them. */
// eslint-disable-next-line @typescript-eslint/consistent-type-definitions -- an SDK JSON payload as is
export type UsageSettings = { account: string };

/**
 * The view the Usage dial's Property Inspector renders. A type alias with
 * mutable arrays, so it is an SDK JSON payload as it is.
 */
// eslint-disable-next-line @typescript-eslint/consistent-type-definitions -- see above
export type UsageInspectorView = {
  type: "usage_view";
  context: string;
  selected: string;
  options: { value: string; label: string }[];
};

/** The account saved in the dial's settings; null for every account or anything invalid. */
export function settingsAccount(settings: unknown): string | null {
  const account = isRecord(settings) ? settings["account"] : undefined;
  if (typeof account !== "string") return null;
  const trimmed = account.trim();
  return trimmed === "" || trimmed.length > MAX_ACCOUNT ? null : trimmed;
}

/** The poller's switch (UsagePoller.setActive). */
export interface UsageActivation {
  setActive(active: boolean): void;
}

/** The action instance of a turn. */
export interface UsageRotateInput {
  readonly id: string;
  showAlert(): Promise<void>;
}

export interface UsageDialEventsDeps {
  readonly dials: UsageDials;
  readonly poller: UsageActivation;
  /** After shutdown began no dial appears and the poller is not switched on. */
  readonly shutdownStarted: () => boolean;
}

export class UsageDialEvents {
  private readonly deps: UsageDialEventsDeps;

  constructor(deps: UsageDialEventsDeps) {
    this.deps = deps;
  }

  /** The dial first, then the poller: activating may redraw at once. */
  appeared(handle: UsageDialHandle, settings?: unknown): void {
    if (this.deps.shutdownStarted()) return;
    this.deps.dials.appear(handle, settingsAccount(settings));
    this.deps.poller.setActive(true);
  }

  /** Polling stops with the last visible Usage dial. */
  disappeared(contextId: string): void {
    this.deps.dials.disappear(contextId);
    this.deps.poller.setActive(this.deps.dials.count > 0);
  }

  /** Stream Deck reports the dial's settings changed. */
  settingsReceived(contextId: string, settings: unknown): void {
    this.deps.dials.setAccount(contextId, settingsAccount(settings));
  }

  /**
   * The Account list for the dial's Property Inspector: every account, the
   * logins that report usage now, and the saved one even when it reports
   * nothing at the moment, so opening the page never loses the choice.
   */
  inspectorView(contextId: string): UsageInspectorView {
    const selected = this.deps.dials.accountOf(contextId);
    const options = [
      { value: ALL_ACCOUNTS, label: "All accounts" },
      ...this.deps.dials.accounts().map((option) => ({ ...option })),
    ];
    if (selected !== null && !options.some((option) => option.value === selected)) {
      options.push({ value: selected, label: `${selected} (no usage reported)` });
    }
    return { type: "usage_view", context: contextId, selected: selected ?? ALL_ACCOUNTS, options };
  }

  /**
   * A message from the dial's Property Inspector. `refresh` asks for the
   * view; `choose` saves an account that is in the list. Returns the settings
   * to store (null when nothing changes) and the view to send back; null for
   * a message that is not the Usage page's.
   */
  inspectorMessage(
    contextId: string,
    payload: unknown,
  ): { readonly save: UsageSettings | null; readonly view: UsageInspectorView } | null {
    if (!isRecord(payload)) return null;
    if (payload["type"] === "usage_refresh")
      return { save: null, view: this.inspectorView(contextId) };
    if (payload["type"] !== "usage_choose") return null;
    const value = payload["value"];
    const known = this.inspectorView(contextId).options.some((option) => option.value === value);
    if (typeof value !== "string" || !known)
      return { save: null, view: this.inspectorView(contextId) };
    this.deps.dials.setAccount(contextId, value === ALL_ACCOUNTS ? null : value);
    return { save: { account: value }, view: this.inspectorView(contextId) };
  }

  /** An alert only when there is nothing to turn through. */
  async rotated(input: UsageRotateInput, ticks: number): Promise<void> {
    if (this.deps.dials.rotate(input.id, ticks) === "not_current") await input.showAlert();
  }

  /** Back to the first item; the result is not signalled. */
  pressed(contextId: string): void {
    this.deps.dials.press(contextId);
  }
}
