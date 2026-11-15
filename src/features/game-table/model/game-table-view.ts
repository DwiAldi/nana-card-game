import type { PublicCard, PublicGameState, PublicPlayer } from "@/types";
import { humanControls } from "@/features/room-recovery/recovery-view";

export type TableStatus = "lobby" | "playing" | "settling" | "game-over";

type RevealedPublicCard = Extract<PublicCard, { isRevealed: true }>;

export interface MultiplayerTableView {
  status: TableStatus;
  viewer?: PublicPlayer;
  activePlayer?: PublicPlayer;
  activePlayerName: string;
  isViewerTurn: boolean;
  canReveal: boolean;
  revealStep: 1 | 2 | 3;
  revealedCards: RevealedPublicCard[];
}

const isRevealed = (card: PublicCard): card is RevealedPublicCard =>
  card.isRevealed;

const getStatus = (state: PublicGameState): TableStatus => {
  if (state.gameStage === "stage:lobby") return "lobby";
  if (state.gameStage === "stage:game-over") return "game-over";
  if (
    state.gameStage === "stage:in-game" &&
    state.gameSubStage === "sub:settling"
  ) {
    return "settling";
  }
  return "playing";
};

export const createMultiplayerTableView = (
  state: PublicGameState,
): MultiplayerTableView => {
  const viewer = state.players.find((player) => player.id === state.viewerId);
  const activePlayer = state.players.find((player) => player.isPlaying);
  const isViewerTurn = activePlayer?.id === state.viewerId;
  const revealedCards = [
    ...state.players.flatMap((player) => player.hand),
    ...state.publicCards,
  ].filter(isRevealed);
  const revealStep = Math.min(revealedCards.length + 1, 3) as 1 | 2 | 3;

  return {
    status: getStatus(state),
    viewer,
    activePlayer,
    activePlayerName: activePlayer?.name ?? "Waiting for players",
    isViewerTurn,
    canReveal:
      state.gameStage === "stage:in-game" &&
      state.gameSubStage === "sub:playing" &&
      humanControls(viewer) &&
      isViewerTurn,
    revealStep,
    revealedCards,
  };
};
