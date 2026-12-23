import type { Metadata } from "next";
import { PlanScreen } from "@/components/screens/plan";

export const metadata: Metadata = { title: "Plan" };

export default function PlanPage() {
  return <PlanScreen />;
}
