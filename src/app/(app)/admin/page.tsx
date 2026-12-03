import type { Metadata } from "next";
import { AdminScreen } from "@/components/screens/admin";

export const metadata: Metadata = { title: "Money" };

export default function AdminPage() {
  return <AdminScreen />;
}
