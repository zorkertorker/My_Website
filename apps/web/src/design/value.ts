import overrides from "./values.json";

// Values are plain React text or local image paths. Links and event handlers stay in JSX.
export function designValue(key: string, fallback: string): string {
  return (overrides as Record<string, string>)[key] ?? fallback;
}
