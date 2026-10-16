import type { Metadata } from "next";
import { EmptyState, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Food" };

export default function Page() {
  return (
    <>
      <PageHeader title="Food" />
      <EmptyState title="No meals yet" description="Log a meal to see your Daily Dozen." />
    </>
  );
}
