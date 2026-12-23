import type { Metadata } from "next";
import { FocusScreen } from "@/components/screens/focus";

export const metadata: Metadata = { title: "Focus time" };

export default function FocusPage() {
  return <FocusScreen />;
}
