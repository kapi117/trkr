import type { Metadata } from "next";
import { EmptyState, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Insights" };

export default function Page() {
  return (
    <>
      <PageHeader title="Insights" />
      <EmptyState title="Not enough data yet" description="Trends appear after a week or so of entries." />
    </>
  );
}
