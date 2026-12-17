/** Extract `File "…"` paths from a numbered batch diff produced by prepare(). */
export function pathsFromDiff(diff: string): string[] {
  const paths: string[] = [];
  for (const line of diff.split("\n")) {
    if (!line.startsWith("File ")) continue;
    try {
      const path = JSON.parse(line.slice(5)) as unknown;
      if (typeof path === "string" && path) paths.push(path);
    } catch {
      /* ignore malformed path headers */
    }
  }
  return paths;
}
