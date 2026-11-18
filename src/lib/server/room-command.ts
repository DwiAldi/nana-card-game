import type { ApiError } from "./errors";
import type { GameTransition } from "./game-repository";
import { createRoomTransition, type RoomReconciliationOptions } from "./room-reconciliation";

/** Construct once per request; consult rejection only AFTER updateGame commits.
 * A storage failure must propagate before this provisional outcome is read.
 */
export function createRoomCommand(ownerId: string, readNow: number | (() => number), options: RoomReconciliationOptions): {
  transition: GameTransition;
  rejection: () => ApiError | undefined;
} {
  let rejection: ApiError | undefined;
  const reconcile = createRoomTransition(ownerId, readNow, options, error => { rejection = error; });
  return {
    transition: state => {
      rejection = undefined;
      return reconcile(state);
    },
    rejection: () => rejection,
  };
}
