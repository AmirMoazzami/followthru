import type { Metadata } from "next";
import { CalendarScreen } from "@/components/screens/calendar";

export const metadata: Metadata = { title: "Calendar" };

export default function CalendarPage() {
  return <CalendarScreen />;
}
