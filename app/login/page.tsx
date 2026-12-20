import { Suspense } from "react";
import { Brand, Screen } from "@/components/screen";
import { Notice } from "@/components/notice";
import { noDashes } from "@/lib/ui/plain-text";
import { LoginForm } from "./login-form";

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <Screen>
      <header className="flex flex-col gap-2.5">
        <Brand />
        <h1 className="text-[34px] leading-[1.12] font-semibold">Speak so the last row hears you.</h1>
        <p className="text-base leading-normal text-muted">Log in with your email. We&apos;ll send you a link, no password needed.</p>
      </header>
      <Suspense>
        <LoginError searchParams={searchParams} />
      </Suspense>
      <LoginForm />
    </Screen>
  );
}

async function LoginError({ searchParams }: Pick<PageProps<"/login">, "searchParams">) {
  const { error } = await searchParams;
  if (typeof error !== "string") return null;
  return (
    <Notice>
      That login link didn&apos;t work ({noDashes(error)}). Please ask for a new one below.
    </Notice>
  );
}
