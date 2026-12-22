/** Make every time inside a block's props relative to the block's own start.
 *  Time keys: at / in / out / start / end / exit, plus any camelCase key ending in "At" or "In" (firstAt, inAt…),
 *  at any depth (marks[].in, steps[].at, pointer[].at are converted too). Plans always use absolute seconds. */
const isTimeKey = (k: string) => /^(at|in|out|start|end|exit)$/.test(k) || /[a-z](At|In)$/.test(k);

export const localizeProps = (props: Record<string, unknown> | undefined, start: number) => {
  const walk = (v: unknown, key?: string): unknown => {
    if (typeof v === "number" && key && isTimeKey(key)) return v - start;
    if (Array.isArray(v)) return v.map((x) => walk(x));
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, k)]));
    return v;
  };
  return (walk(props ?? {}) as Record<string, unknown>) ?? {};
};
