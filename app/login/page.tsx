import { Suspense } from "react";
import { Screen } from "@/components/screen";
import { Notice } from "@/components/notice";
import { AuthHeader } from "@/components/auth-header";
import { AuthForm } from "./auth-form";

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <Screen>
      <AuthHeader title="Speak so the last row hears you." lede="Log in to keep practising." />
      <Suspense>
        <LinkError searchParams={searchParams} />
      </Suspense>
      <AuthForm mode="login" />
    </Screen>
  );
}

// /auth/confirm sends a failed password reset link back here with ?error=.
async function LinkError({ searchParams }: Pick<PageProps<"/login">, "searchParams">) {
  const { error } = await searchParams;
  if (typeof error !== "string") return null;
  return <Notice>That link didn&apos;t work or has expired. Tap Forgot password? to get a new one.</Notice>;
}
