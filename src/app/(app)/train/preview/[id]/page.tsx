import type { Metadata } from "next";
import { Suspense } from "react";
import { TemplatePreview } from "@/components/train/template-preview";
import { Skeleton } from "@/components/ui";

export const metadata: Metadata = { title: "Workout preview" };

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<Skeleton className="mt-6 h-40" />}>
      {params.then(({ id }) => (
        <TemplatePreview id={id} />
      ))}
    </Suspense>
  );
}
