import { Screen } from "@/components/screen";
import { AuthHeader } from "@/components/auth-header";
import { AuthForm } from "@/app/login/auth-form";

export default function SignUpPage() {
  return (
    <Screen>
      <AuthHeader title="Speak so the last row hears you." lede="Create your account to start practising." />
      <AuthForm mode="signup" />
    </Screen>
  );
}
