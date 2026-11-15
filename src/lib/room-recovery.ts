/** Shared recovery contracts; safe to import from the browser. */
export const RECONNECT_GRACE_MS = 60_000;
export const BOT_REVEAL_DELAY_MS = 1000;

export type SeatController = "human" | "bot";

export interface SeatRecovery {
  controller: SeatController;
  /** Controller incarnations must use the next room revision, including on re-entry. */
  controlRevision: number;
  returnRequested: boolean;
  excluded: boolean;
}

/** A positive safe-integer round and nonnegative safe-integer controller revision. */
export interface ControlPrecondition {
  roundNumber: number;
  controlRevision: number;
}

/** Return a fresh, explicitly mapped value, never a shared mutable default. */
export function recoveryOf(player: { recovery?: SeatRecovery }): SeatRecovery {
  return {
    controller: player.recovery?.controller ?? "human",
    controlRevision: player.recovery?.controlRevision ?? 0,
    returnRequested: player.recovery?.returnRequested ?? false,
    excluded: player.recovery?.excluded ?? false,
  };
}
