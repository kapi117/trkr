"use client";

import { PageHeader } from "@/components/ui";
import { Assistant } from ".";

/** Full-page variant others can mount. Same component, roomier thread. */
export function AssistantPage() {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Assistant" />
      <Assistant />
    </div>
  );
}
