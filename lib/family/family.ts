// Семейный бюджет: кто сколько потратил и кто кому должен.
//
// Одна книга на семью — у каждого свои устройства, и каждое помнит, чьё оно
// (components/family). Операция несёт участника — кто платил — и пометку
// «общая»: общая трата делится поровну на всех участников, личная никого,
// кроме самого участника, не касается.
//
// Общая трата делится на тех, кто был в семье в её день (Member.since): новый
// участник не должен за то, что купили до него. У кого дня нет — был всегда.
//
// Долги считаются по ОБЩИМ тратам за всё время, а не за месяц: «Саша оплатил
// продукты в сентябре» не забывается первого октября. Отметка «Рассчитались»
// (familySettlements) гасит долг деньгами из рук в руки.
//
// Чистые функции: экран «Семья» и проверки зовут одно и то же.

import { roundMoney } from "@/lib/utils";
import { isTransfer } from "@/lib/transactions/transfers";

export type Member = {
  id: string;
  name: string;
  color: string;
  /** С какого дня в семье, YYYY-MM-DD; нет — был всегда. */
  since?: string;
};

export type FamilyTransaction = {
  amount: number;
  type: string;
  date: string;
  memberId?: string;
  shared?: boolean;
  transferId?: string;
  description?: string | null;
};

export type Settlement = { id: string; from: string; to: string; amount: number; date: string };

export type FamilyPicture = {
  month: string;
  /** Траты за месяц по участникам — личные и их доля общих. */
  perMember: Array<{
    id: string;
    name: string;
    color: string;
    personal: number;
    sharedPaid: number;
    sharedShare: number;
    total: number;
  }>;
  /** Траты за месяц без участника — записанные до того, как завели семью. */
  unassigned: number;
  sharedTotal: number;
  /** Баланс по общим тратам за всё время: плюс — ему должны, минус — он должен. */
  balances: Array<{ id: string; balance: number }>;
  /** Кто кому сколько отдать, чтобы сойтись. Переводов — как можно меньше. */
  debts: Array<{ from: string; to: string; amount: number }>;
};

const round = roundMoney;

// Перевод между своими счетами — не трата. Узнаём его, как и везде, по
// transferId или по пометке [transfer:…] в описании (переводы до 1.10.0).
const isSpending = (row: FamilyTransaction) =>
  row.type === "EXPENSE" &&
  !isTransfer({ description: row.description ?? null, transferId: row.transferId });

/** На кого делится общая трата: кто был в семье в её день, и всегда — кто платил. */
function sharersOf(members: Member[], row: FamilyTransaction): Member[] {
  const day = row.date.slice(0, 10);
  return members.filter(
    (member) => member.id === row.memberId || !member.since || member.since <= day
  );
}

export function familyPicture(
  members: Member[],
  transactions: FamilyTransaction[],
  settlements: Settlement[],
  month: string
): FamilyPicture {
  const ids = new Set(members.map((member) => member.id));
  const inMonth = transactions.filter((row) => isSpending(row) && row.date.startsWith(month));

  // Split once per month and group of eligible members. Integer cents
  // preserve the total even for 100 / 3. Stable IDs make both devices give
  // the remainder to the same people regardless of the order of the list.
  const groups = new Map<string, { period: string; participants: string[]; cents: number }>();
  const paid = new Map<string, number>();
  const shares = new Map<string, number>();
  const balance = new Map(members.map((member) => [member.id, 0]));
  const cents = (value: number) => Math.round(roundMoney(value) * 100);
  const add = (map: Map<string, number>, key: string, value: number) => {
    map.set(key, (map.get(key) ?? 0) + value);
  };
  for (const row of transactions) {
    if (!isSpending(row) || !row.shared || !row.memberId || !ids.has(row.memberId)) continue;
    const period = row.date.slice(0, 7);
    const participants = sharersOf(members, row)
      .map((m) => m.id)
      .sort();
    const key = JSON.stringify([period, participants]);
    const group = groups.get(key) ?? { period, participants, cents: 0 };
    const amount = cents(row.amount);
    group.cents += amount;
    groups.set(key, group);
    add(balance, row.memberId, amount);
    if (period === month) add(paid, row.memberId, amount);
  }
  for (const group of groups.values()) {
    const each = Math.floor(group.cents / group.participants.length);
    const remainder = group.cents - each * group.participants.length;
    group.participants.forEach((id, index) => {
      const part = each + (index < remainder ? 1 : 0);
      if (group.period === month) add(shares, id, part);
      add(balance, id, -part);
    });
  }
  const perMember = members.map((member) => {
    const personal = inMonth
      .filter((row) => row.memberId === member.id && !row.shared)
      .reduce((sum, row) => sum + row.amount, 0);
    const sharedPaid = (paid.get(member.id) ?? 0) / 100;
    const sharedShare = (shares.get(member.id) ?? 0) / 100;
    return {
      id: member.id,
      name: member.name,
      color: member.color,
      personal: round(personal),
      sharedPaid: round(sharedPaid),
      sharedShare: round(sharedShare),
      total: round(personal + sharedShare)
    };
  });

  const unassigned = round(
    inMonth
      .filter((row) => !row.memberId || !ids.has(row.memberId))
      .reduce((sum, row) => sum + row.amount, 0)
  );
  const sharedTotal = [...paid.values()].reduce((sum, value) => sum + value, 0) / 100;
  for (const settlement of settlements) {
    if (!ids.has(settlement.from) || !ids.has(settlement.to)) continue;
    add(balance, settlement.from, cents(settlement.amount));
    add(balance, settlement.to, -cents(settlement.amount));
  }
  const balances = members.map((member) => ({
    id: member.id,
    balance: (balance.get(member.id) ?? 0) / 100
  }));

  return { month, perMember, unassigned, sharedTotal, balances, debts: settleUp(balances) };
}

/**
 * Кто кому сколько: должники по очереди закрывают тех, кому должны, — от
 * самых крупных. Для семьи из двух-четырёх человек это и есть наименьшее
 * число переводов.
 */
export function settleUp(balances: Array<{ id: string; balance: number }>): FamilyPicture["debts"] {
  const owe = balances
    .filter((item) => item.balance < -0.004)
    .map((item) => ({ id: item.id, left: -item.balance }))
    .sort((a, b) => b.left - a.left);
  const get = balances
    .filter((item) => item.balance > 0.004)
    .map((item) => ({ id: item.id, left: item.balance }))
    .sort((a, b) => b.left - a.left);
  const debts: FamilyPicture["debts"] = [];
  let i = 0;
  let j = 0;
  while (i < owe.length && j < get.length) {
    const amount = Math.min(owe[i].left, get[j].left);
    if (amount > 0.004) debts.push({ from: owe[i].id, to: get[j].id, amount: round(amount) });
    owe[i].left -= amount;
    get[j].left -= amount;
    if (owe[i].left <= 0.004) i += 1;
    if (get[j].left <= 0.004) j += 1;
  }
  return debts;
}
