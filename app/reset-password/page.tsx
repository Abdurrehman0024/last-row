import { Screen } from "@/components/screen";
import { AuthHeader } from "@/components/auth-header";
import { AuthForm } from "@/app/login/auth-form";

// Reached from the reset email via /auth/confirm, which signs the student in first.
// proxy.ts sends anyone signed out to /login.
export default function ResetPasswordPage() {
  return (
    <Screen>
      <AuthHeader title="Choose a new password" lede="You'll use it to log in from now on." />
      <AuthForm mode="reset" />
    </Screen>
  );
}
