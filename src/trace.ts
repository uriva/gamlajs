interface StackFrame {
  file: string;
  line: number;
  column: number;
}
const frameToString = ({ line, file, column }: StackFrame) =>
  `${file}:${line}:${column}`;

const parseStackLine = (stackLine: string): StackFrame | null => {
  const matches = /\s+at\s+(.+\s)?\(?(.+):(\d+):(\d+)\)?/.exec(stackLine) ||
    /(.+)@(.+):(\d+):(\d+)/g.exec(stackLine); // Safari style
  if (!matches) return null;
  const [, , file, line, column] = matches;
  return { file, line: parseInt(line), column: parseInt(column) };
};

const parseStackTrace = (trace: string, picker: (lines: string[]) => string) =>
  parseStackLine(picker(trace.split("\n")));

/** Extract file:line:column from an existing Error's stack at given depth. */
export const locationFromError = (error: Error, depth: number): string => {
  const x = parseStackTrace(error.stack as string, (x) => x[depth]);
  return x ? frameToString(x) : "stack line could not be parsed";
};

/**
 * Get file:line:column of the calling stack frame at given depth.
 * @example
 * currentLocation(2) // '/path/file.ts:10:5'
 */
export const currentLocation = (depth: number): string =>
  locationFromError(new Error(), depth);
