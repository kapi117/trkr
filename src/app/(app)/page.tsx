import type { Metadata } from "next";
import { EmptyState, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Today" };

export default function Page() {
  return (
    <>
      <PageHeader title="Today" />
      <EmptyState title="Nothing logged yet" description="Tell Claude what you did, or log it here." />
    </>
  );
}
