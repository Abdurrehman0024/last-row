/** One small side-to-side shake on what needs attention. Skipped with reduced motion; no layout change. */
export function shake(el: Element | null | undefined) {
  if (!el || typeof window === "undefined" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  el.animate(
    [
      { transform: "translateX(0)" },
      { transform: "translateX(-6px)" },
      { transform: "translateX(6px)" },
      { transform: "translateX(-4px)" },
      { transform: "translateX(4px)" },
      { transform: "translateX(0)" },
    ],
    { duration: 380, easing: "ease-out" },
  );
}
