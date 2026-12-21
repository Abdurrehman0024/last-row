import { Screen } from "@/components/screen";
import { AuthHeader } from "@/components/auth-header";
import { AuthForm } from "@/app/login/auth-form";

export default function ForgotPasswordPage() {
  return (
    <Screen>
      <AuthHeader title="Reset your password" lede="Enter your email and we'll send you a link to choose a new one." />
      <AuthForm mode="forgot" />
    </Screen>
  );
}
