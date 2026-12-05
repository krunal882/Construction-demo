import { z } from "zod";

const formatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
});

export function parsePaise(value: string): number | undefined {
  const match = /^(\d{1,15})(?:\.(\d{1,2}))?$/.exec(value.trim());
  if (!match) return undefined;
  const minor =
    BigInt(match[1]) * 100n + BigInt((match[2] ?? "").padEnd(2, "0"));
  return minor <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(minor) : undefined;
}

export const positiveRupees = z
  .string()
  .trim()
  .refine(
    (value) => (parsePaise(value) ?? 0) > 0,
    "Enter a positive amount with up to two decimal places",
  );

export function paiseInput(value: number) {
  const minor = BigInt(value);
  return `${minor / 100n}.${String(minor % 100n).padStart(2, "0")}`;
}

export function formatPaise(value: number) {
  if (!Number.isSafeInteger(value)) return "—";
  const amount = BigInt(Math.abs(value));
  const rupees = amount / 100n;
  const whole = value < 0 ? (rupees ? -rupees : -0) : rupees;
  return formatter
    .formatToParts(whole)
    .map((part) =>
      part.type === "fraction"
        ? String(amount % 100n).padStart(2, "0")
        : part.value,
    )
    .join("");
}
