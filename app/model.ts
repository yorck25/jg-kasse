export const roles = ["Kassenwart", "Schäffer", "Mitglied"];
export const states = [
  "Erhalten",
  "Privat bezahlt",
  "Erstattet",
  "Direkt bezahlt",
  "Eingenommen",
];
export type User = { id: number; name: string; role: string };
export type EventRow = {
  id: number;
  name: string;
  day: string;
  income: number;
  cost: number;
};
export type Entry = {
  id: number;
  event: number;
  title: string;
  day: string;
  category: string;
  amount: number;
  status: string;
  person: string;
  method: string;
  file: number;
  mime: string | null;
  uploader: string | null;
};
export const coins = [1, 2, 5, 10, 20, 50, 100, 200];
export const notes = [500, 1000, 2000, 5000, 10000, 20000, 50000];
export const denominations = [...coins, ...notes];
export type Counts = Record<number, number>;
export function cashTotal(counts: Counts) {
  return denominations.reduce(
    (sum, value) => sum + value * (counts[value] ?? 0),
    0,
  );
}
export type Till = {
  event: number;
  slot: number;
  name: string;
  opening: number;
  closing: number | null;
  opening_counts: string | null;
  closing_counts: string | null;
};
export type Data = {
  tills: Till[];
  setup: boolean;
  user?: User;
  users: User[];
  events: EventRow[];
  entries: Entry[];
  years: number[];
  counts?: Counts;
  audit?: { opening: number; cash: number; bank: number; closed: number };
};
