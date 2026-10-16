import type { Metadata } from "next";
import { TrainHome } from "@/components/train/train-home";

export const metadata: Metadata = { title: "Train" };

export default function Page() {
  return <TrainHome />;
}
