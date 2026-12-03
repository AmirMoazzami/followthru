import type { Metadata } from "next";
import { WatchPreview } from "@/components/screens/watch-preview";

export const metadata: Metadata = { title: "Watch" };

export default function WatchPage() {
  return <WatchPreview />;
}
