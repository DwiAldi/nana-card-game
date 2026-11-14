"use client";

import { useSearchParams } from "next/navigation";
import { HomeScreen } from "@/features/home/HomeScreen";

export default function GamePage() {
  const joinParam = useSearchParams().get("join");
  return <HomeScreen joinParam={joinParam} />;
}
