"use client";

import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Notice } from "@/components/notice";
import { noDashes } from "@/lib/ui/plain-text";

export function LoginForm() {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [message, setMessage] = useState("");
  const sentHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (state === "sent") sentHeading.current?.focus();
  }, [state]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setState("sending");
    const supabase = createClient();
    // Sent from the browser so the PKCE code verifier cookie lives in this browser;
    // /auth/confirm exchanges the code for a session.
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: `${window.location.origin}/auth/confirm?next=/home` },
    });
    if (error) {
      setState("error");
      setMessage(error.message);
    } else {
      setState("sent");
    }
  }

  if (state === "sent")
    return (
      <section className="flex flex-1 flex-col gap-3" aria-labelledby="sent-heading">
        <h2 id="sent-heading" ref={sentHeading} tabIndex={-1} className="text-2xl font-semibold outline-none">
          Check your email
        </h2>
        <p className="text-base leading-normal text-muted">
          We sent a link to <span className="font-medium break-all text-text">{email.trim()}</span>. Open it in this browser to log in.
        </p>
        <div className="mt-auto pt-6">
          <Button variant="outline" onClick={() => setState("idle")}>
            Use a different email
          </Button>
        </div>
      </section>
    );

  return (
    <form onSubmit={onSubmit} className="flex flex-1 flex-col gap-5" noValidate={false}>
      <div className="flex flex-col gap-2">
        <Label htmlFor="email">Email</Label>
        <Input
          id="email"
          type="email"
          name="email"
          autoComplete="email"
          inputMode="email"
          autoCapitalize="none"
          spellCheck={false}
          required
          placeholder="you@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          aria-invalid={state === "error" || undefined}
          aria-describedby={state === "error" ? "login-error" : undefined}
        />
      </div>
      {state === "error" && (
        <Notice>
          <span id="login-error">Could not send the link: {noDashes(message)}</span>
        </Notice>
      )}
      <div className="mt-auto pt-6">
        <Button type="submit" disabled={state === "sending"}>
          {state === "sending" ? "Sending the link" : "Send me a login link"}
        </Button>
      </div>
    </form>
  );
}
