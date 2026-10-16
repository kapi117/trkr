import type { Metadata } from "next";
import { EmptyState, PageHeader } from "@/components/ui";

export const metadata: Metadata = { title: "Train" };

export default function Page() {
  return (
    <>
      <PageHeader title="Train" />
      <EmptyState title="No workouts yet" description="Templates and generated sessions will show up here." />
    </>
  );
}
