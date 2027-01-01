export function grade(
  checks: readonly { kind: string }[],
  answer: string,
  calls: string[],
  before: Record<string, string>,
  after: Record<string, string>,
): { kind: string; pass: boolean | null }[]
