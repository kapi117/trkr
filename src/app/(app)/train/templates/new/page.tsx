import type { Metadata } from "next";
import { TemplateEditor } from "@/components/train/template-editor";

export const metadata: Metadata = { title: "New template" };

export default function Page() {
  return <TemplateEditor />;
}
