import { apiText } from "@/lib/i18n/api-text";

// Compare inside the serialized write, before reversing a payment or moving money.
// An empty timestamp means the form saw a legacy row without a stamp.
// Older callers can omit the stamp, but editing a deleted row must always fail.
export function checkEdit(
  row: { id: string; updatedAt?: string } | undefined,
  input: Record<string, string>,
  balance?: number
) {
  if (
    !row ||
    (input.expectedUpdatedAt !== undefined && input.expectedUpdatedAt !== (row.updatedAt ?? "")) ||
    (input.expectedBalance !== undefined && Number(input.expectedBalance) !== balance)
  ) {
    throw new Error(apiText("api.edit.stale"));
  }
}
