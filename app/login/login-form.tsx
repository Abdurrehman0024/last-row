"use client";

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

export function LoginForm() {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [message, setMessage] = useState("");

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

  if (state === "sent") return <p>Check your email for the login link. Open it in this browser.</p>;

  return (
    <form onSubmit={onSubmit}>
      <label>
        Email{" "}
        <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>{" "}
      <button type="submit" disabled={state === "sending"}>
        {state === "sending" ? "Sending…" : "Send login link"}
      </button>
      {state === "error" && <p role="alert">Could not send the link: {message}</p>}
    </form>
  );
}
