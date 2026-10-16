import type { Metadata } from "next";
import { Suspense } from "react";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in" };

export default function LoginPage() {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-10 px-5 py-12">
      <div className="flex flex-col gap-3">
        <span className="grid size-16 place-items-center rounded-card border-2 border-line bg-strength font-display text-3xl font-extrabold text-on-accent shadow-nb">
          t
        </span>
        <h1 className="text-3xl font-extrabold tracking-tight">trkr</h1>
        <p className="text-ink-muted">Your own record of training, food and sleep.</p>
      </div>
      <Suspense>
        <LoginForm />
      </Suspense>
    </main>
  );
}
