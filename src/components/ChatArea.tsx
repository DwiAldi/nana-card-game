"use client";

import { useState } from "react";
import type { MultiplayerAction, Message } from "@/types";
import styles from "./chat-area.module.css";

const toHHSS = (timestamp: number) =>
  new Date(timestamp).toLocaleTimeString("en-US", {
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
  });

export default function ChatArea({ messages, act, disabled = false }: {
  messages: Message[];
  act: (action: MultiplayerAction, data?: unknown) => void;
  disabled?: boolean;
}) {
  const [message, setMessage] = useState("");
  const sendMessage = () => {
    if (disabled || !message.trim()) return;
    act("chat", { message });
    setMessage("");
  };

  return (
    <section className={styles.chat} aria-label="Room chat">
      <h2>Room chat</h2>
      <div className={styles.messages} role="log" aria-label="Messages" tabIndex={0}>
        {messages.length === 0 ? (
          <p className={styles.empty}>No messages yet. Say hello!</p>
        ) : messages.map((item, index) => (
          <p key={`${item.timestamp}-${index}`}>
            <time>{toHHSS(item.timestamp)}</time>{" "}
            <strong>{item.playerName}:</strong> {item.content}
          </p>
        ))}
      </div>
      <form className={styles.composer} onSubmit={(event) => {
        event.preventDefault();
        sendMessage();
      }}>
        <input
          aria-label="Message"
          placeholder="Send a message…"
          value={message}
          maxLength={500}
          onChange={(event) => setMessage(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) {
              event.preventDefault();
              sendMessage();
            }
          }}
          enterKeyHint="send"
          disabled={disabled}
        />
        <button type="submit" aria-label="Send message" disabled={disabled || !message.trim()}>Send</button>
      </form>
    </section>
  );
}
