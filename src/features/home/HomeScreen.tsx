"use client";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import GameRuleButton from "@/components/GameRuleButton";
import { gameApi } from "@/lib/client-api";
import { useJoinRoomId } from "@/lib/use-join-room-id";
import { useGameSettingsStore } from "@/store/setting-store";
import styles from "./home.module.css";

export function HomeScreen({ joinParam }: { joinParam: string | null }) {
  const router = useRouter();
  const { playerName, setPlayerName } = useGameSettingsStore();
  const { joinRoomId, setJoinRoomId } = useJoinRoomId(joinParam);
  const [mode, setMode] = useState<"create" | "join" | null>(joinParam ? "join" : null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [errorField, setErrorField] = useState<"name" | "code">("name");
  const [revealed, setRevealed] = useState<number[]>([]);
  const nameRef = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);

  function choose(nextMode: "create" | "join") {
    setMode(nextMode);
    setError("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !mode) return;
    if (!playerName.trim()) {
      setError("Enter your name.");
      setErrorField("name");
      nameRef.current?.focus();
      return;
    }
    if (mode === "join" && !joinRoomId.trim()) {
      setError("Enter a room code.");
      setErrorField("code");
      codeRef.current?.focus();
      return;
    }
    setPending(true);
    setError("");
    try {
      const next = mode === "create"
        ? await gameApi.host(playerName)
        : await gameApi.join(joinRoomId.trim().toLowerCase(), playerName);
      router.push(`/${next.gameId}`);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The request failed");
      setErrorField(mode === "join" ? "code" : "name");
      (mode === "join" ? codeRef : nameRef).current?.focus();
    } finally {
      setPending(false);
    }
  }

  return (
    <main className={styles.home}>
      <div className={styles.content}>
        <header className={styles.top}>
          <div className={styles.brand}>NANA <span>GAME NIGHT</span></div>
          <div className={styles.utilities}>
            <GameRuleButton />
            <a href="https://github.com/DwiAldi/nana-card-game" target="_blank"
              rel="noopener noreferrer" aria-label="Open NANA source code on GitHub">GitHub ↗</a>
          </div>
        </header>
        <div className={styles.hero}>
          <p className={styles.eyebrow}>ONE TABLE · ENDLESS SURPRISES</p>
          <h1>Find the three. Keep the night.</h1>
          <p>Invite friends or warm up against the bots.</p>
        </div>
        <div className={styles.tabletop}>
          <div className={styles.fan} aria-label="Sample cards">
            {[3, 7, 4, 5, 9].map((value, index) => (
              <button className={styles.sampleCard} key={index} type="button"
                aria-label={revealed.includes(index)
                  ? `Sample card ${index + 1}: ${value}`
                  : `Flip sample card ${index + 1}`}
                aria-pressed={revealed.includes(index)}
                data-revealed={revealed.includes(index) || undefined}
                style={{ "--card-index": index, "--card-offset": index - 2 } as React.CSSProperties}
                onClick={() => setRevealed((current) => current.includes(index)
                  ? current.filter((entry) => entry !== index) : [...current, index])}>
                {revealed.includes(index) ? value : <Image src="/img/nana/card_back.png"
                  alt="" width={165} height={249} unoptimized className={styles.cardBack} />}
              </button>
            ))}
          </div>
        </div>
        <p className={styles.tip}>Tap a sample card, then choose how to play.</p>
        <div className={styles.modes} aria-label="Choose a game mode">
          <button className={styles.primaryMode} type="button" onClick={() => choose("create")}
            aria-expanded={mode === "create"}>
            <strong>Play with friends</strong><span>Host a room. Share a code. Gather your table.</span>
            <b>Create a room ↗</b>
          </button>
          <button className={styles.mode} type="button" onClick={() => choose("join")}
            aria-expanded={mode === "join"}>
            <strong>Join with code</strong><span>Have an invite? Pull up a chair.</span>
            <b>Join a room ↗</b>
          </button>
          <button className={styles.mode} type="button" onClick={() => router.push("/local")}>
            <strong>Play against bots</strong><span>Practice your memory on your own time.</span>
            <b>Set up a game ↗</b>
          </button>
        </div>
        {mode && <section className={styles.formArea} aria-label={mode === "join" ? "Join a room" : "Create a room"}>
          <h2>{mode === "join" ? "Join a room" : "Create a room"}</h2>
          <form onSubmit={(event) => void submit(event)} noValidate>
            <div className={styles.fields}>
              <div className={styles.field}>
                <label htmlFor="home-player-name">Your name</label>
                <input id="home-player-name" ref={nameRef} value={playerName} maxLength={40} autoComplete="name"
                  aria-invalid={Boolean(error && errorField === "name")}
                  aria-describedby={error && errorField === "name" ? "home-name-error" : undefined}
                  onChange={(event) => { setPlayerName(event.target.value); setError(""); }} />
                {error && errorField === "name" && <p id="home-name-error" className={styles.error} role="alert">{error}</p>}
              </div>
              {mode === "join" && <div className={styles.field}>
                <label htmlFor="home-room-code">Room code</label>
                <input id="home-room-code" ref={codeRef} value={joinRoomId} autoComplete="off" spellCheck={false}
                  aria-invalid={Boolean(error && errorField === "code")}
                  aria-describedby={error && errorField === "code" ? "home-code-error" : undefined}
                  onChange={(event) => { setJoinRoomId(event.target.value); setError(""); }} />
                {error && errorField === "code" && <p id="home-code-error" className={styles.error} role="alert">{error}</p>}
              </div>}
            </div>
            <button className={styles.submit} type="submit" disabled={pending}>
              {pending ? "Please wait…" : mode === "join" ? "Join room" : "Create room"}
            </button>
          </form>
        </section>}
      </div>
    </main>
  );
}
