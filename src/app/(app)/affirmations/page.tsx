import type { Metadata } from "next";
import { AffirmationsScreen } from "@/components/screens/affirmations";

export const metadata: Metadata = { title: "Affirmations" };

export default function AffirmationsPage() {
  return <AffirmationsScreen />;
}
