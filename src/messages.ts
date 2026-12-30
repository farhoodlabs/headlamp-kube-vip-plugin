/** English keys are also the fallback when a translation isn't available. */
export type Values = Record<string, string | number>;
export type Translate = (key: string, values?: Values) => string;
export const english: Translate = (key, values) =>
  key.replace(/\{\{(\w+)\}\}/g, (_, name) => String(values?.[name] ?? ''));

/** Mark constant labels for extraction when a table or setting is defined. */
export const msg = (key: string) => key;
