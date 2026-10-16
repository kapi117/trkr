import type { Metadata } from "next";
import { Suspense } from "react";
import { TemplateEditor } from "@/components/train/template-editor";
import { Skeleton } from "@/components/ui";

export const metadata: Metadata = { title: "Edit template" };

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<Skeleton className="mt-6 h-40" />}>
      {params.then(({ id }) => (
        <TemplateEditor id={id} />
      ))}
    </Suspense>
  );
}
