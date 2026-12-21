"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Notice } from "@/components/notice";
import { shake } from "@/lib/ui/shake";
import { PASSWORD_MIN, type AuthField, type AuthMode } from "@/lib/auth";
import { logIn, sendReset, setNewPassword, signUp, type AuthState } from "./actions";

const ACTIONS = { login: logIn, signup: signUp, forgot: sendReset, reset: setNewPassword } as const;

const SUBMIT: Record<AuthMode, [idle: string, busy: string]> = {
  login: ["Log in", "Logging in"],
  signup: ["Create account", "Creating your account"],
  forgot: ["Send reset link", "Sending the link"],
  reset: ["Save new password", "Saving"],
};

const err = "text-[15px] leading-snug font-semibold text-text";
const link = "inline-flex min-h-11 items-center text-[15px] font-medium text-muted underline underline-offset-4 hover:text-text";

/** Log in, sign up, forgot password and new password: one form, the fields each mode needs. */
export function AuthForm({ mode }: { mode: AuthMode }) {
  const [state, action, pending] = useActionState<AuthState, FormData>(ACTIONS[mode], {});
  const refs = {
    email: useRef<HTMLInputElement>(null),
    password: useRef<HTMLInputElement>(null),
    confirm: useRef<HTMLInputElement>(null),
  };
  const sentHeading = useRef<HTMLHeadingElement>(null);

  // After a refused submit, focus and shake the first field that needs attention.
  useEffect(() => {
    const first = (["email", "password", "confirm"] as AuthField[]).find((f) => state.errors?.[f]);
    if (first) {
      refs[first].current?.focus();
      shake(refs[first].current);
    }
    if (state.sent) sentHeading.current?.focus();
    // refs are stable; only a new answer should move focus.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  if (mode === "forgot" && state.sent)
    return (
      <section className="flex flex-1 flex-col gap-3" aria-labelledby="sent-heading">
        <h2 id="sent-heading" ref={sentHeading} tabIndex={-1} className="text-2xl font-semibold outline-none">
          Check your email
        </h2>
        <p className="text-base leading-normal text-muted">
          If an account uses <span className="font-medium break-all text-text">{state.email}</span>, we sent it a link to
          choose a new password. Open it in this browser.
        </p>
        <div className="mt-auto pt-6">
          <Button variant="outline" asChild>
            <Link href="/login">Back to log in</Link>
          </Button>
        </div>
      </section>
    );

  const e = state.errors ?? {};
  const newPassword = mode === "signup" || mode === "reset";
  // React resets the form after each answer; `key` remounts a field so its defaultValue shows again.
  const field = (name: AuthField, label: string, props: React.ComponentProps<"input">, key?: string) => (
    <div key={key} className="flex flex-col gap-2">
      <Label htmlFor={name}>{label}</Label>
      <Input
        ref={refs[name]}
        id={name}
        name={name}
        required
        aria-invalid={Boolean(e[name]) || undefined}
        aria-describedby={e[name] ? `${name}-error` : props["aria-describedby"]}
        {...props}
      />
      {e[name] && (
        <p id={`${name}-error`} className={err}>
          {e[name]}
        </p>
      )}
    </div>
  );

  return (
    <form action={action} className="flex flex-1 flex-col gap-5" noValidate>
      {mode !== "reset" &&
        field("email", "Email", {
          type: "email",
          autoComplete: "email",
          inputMode: "email",
          autoCapitalize: "none",
          spellCheck: false,
          placeholder: "you@example.com",
          defaultValue: state.email,
        }, `email-${state.email ?? ""}`)}
      {mode !== "forgot" && (
        <div className="flex flex-col gap-1">
          {field("password", "Password", {
            type: "password",
            autoComplete: newPassword ? "new-password" : "current-password",
            minLength: newPassword ? PASSWORD_MIN : undefined,
            "aria-describedby": newPassword ? "password-hint" : undefined,
          })}
          {newPassword && !e.password && (
            <p id="password-hint" className="text-[13px] leading-snug text-subtle">
              At least {PASSWORD_MIN} characters.
            </p>
          )}
          {mode === "login" && (
            <Link href="/forgot-password" className={`${link} self-end`}>
              Forgot password?
            </Link>
          )}
        </div>
      )}
      {newPassword && field("confirm", "Confirm password", { type: "password", autoComplete: "new-password" })}

      {state.message && <Notice>{state.message}</Notice>}

      <div className="mt-auto flex flex-col items-center gap-2 pt-6">
        <Button type="submit" loading={pending}>
          {SUBMIT[mode][pending ? 1 : 0]}
        </Button>
        {mode === "login" && (
          <p className="text-[15px] text-muted">
            New here?{" "}
            <Link href="/signup" className={link}>
              Create an account
            </Link>
          </p>
        )}
        {mode === "signup" && (
          <p className="text-[15px] text-muted">
            Have an account?{" "}
            <Link href="/login" className={link}>
              Log in
            </Link>
          </p>
        )}
        {mode === "forgot" && (
          <Link href="/login" className={link}>
            Back to log in
          </Link>
        )}
      </div>
    </form>
  );
}
