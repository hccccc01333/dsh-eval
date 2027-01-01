export function runRegression(
  args: readonly string[],
  io: {
    stdout: { write(text: string): unknown }
    stderr: { write(text: string): unknown }
  },
): Promise<number>
