import { redirect } from "next/navigation";

// Recording happens on Home now (one tap on the yellow button). This URL stays for old links
// and bookmarks. proxy.ts answers it first (sign-in and consent, then a 307 to /home); this
// is the fallback if the proxy ever stops matching it.
export default function RecordPage() {
  redirect("/home");
}
