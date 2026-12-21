import { Brand } from "@/components/screen";

/** The top of the log in, sign up and password screens. */
export function AuthHeader({ title, lede }: { title: string; lede: string }) {
  return (
    <header className="flex flex-col gap-2.5">
      <Brand />
      <h1 className="text-[34px] leading-[1.12] font-semibold">{title}</h1>
      <p className="text-base leading-normal text-muted">{lede}</p>
    </header>
  );
}
