import type { Metadata } from "next";
import { EmptyState, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Log" };

export default function Page() {
  return (
    <>
      <PageHeader title="Log" />
      <EmptyState title="Nothing in the log" description="Activities, meals, sleep and notes will appear in time order." />
    </>
  );
}
