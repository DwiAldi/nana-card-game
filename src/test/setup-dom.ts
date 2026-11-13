import { cleanup } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, vi } from "vitest";

type MockImageProps = ComponentProps<"img"> & {
  fill?: boolean;
  priority?: boolean;
};

afterEach(() => {
  cleanup();
});

vi.mock("next/image", async () => {
  const { createElement } = await import("react");

  return {
    default: ({ fill, priority, ...imageProps }: MockImageProps) => {
      void fill;
      void priority;

      return createElement("img", imageProps);
    },
  };
});
