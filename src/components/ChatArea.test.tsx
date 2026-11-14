// @vitest-environment happy-dom

import { ChakraProvider, defaultSystem } from "@chakra-ui/react";
import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import ChatArea from "./ChatArea";

test("presents an intentional empty chat and a labeled composer", () => {
  render(<ChakraProvider value={defaultSystem}><ChatArea messages={[]} act={() => undefined} /></ChakraProvider>);
  expect(screen.getByRole("region", { name: "Room chat" })).toBeDefined();
  expect(screen.getByText("No messages yet. Say hello!")).toBeDefined();
  expect(screen.getByRole("textbox", { name: "Message" })).toBeDefined();
});

test("sends a message with Enter and clears the composer", () => {
  const act = vi.fn();
  render(<ChakraProvider value={defaultSystem}><ChatArea messages={[]} act={act} /></ChakraProvider>);
  const input = screen.getByRole("textbox", { name: "Message" });
  fireEvent.change(input, { target: { value: "Hello" } });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(act).toHaveBeenCalledWith("chat", { message: "Hello" });
  expect((input as HTMLInputElement).value).toBe("");
});

test("does not send while disabled, including keyboard submission", () => {
  const act = vi.fn();
  render(<ChakraProvider value={defaultSystem}><ChatArea messages={[]} act={act} disabled /></ChakraProvider>);
  const input = screen.getByRole("textbox", { name: "Message" });
  fireEvent.change(input, { target: { value: "Hello" } });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(act).not.toHaveBeenCalled();
});
