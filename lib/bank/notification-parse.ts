// Разбор уведомлений банка: «Покупка 450 ₽, Пятёрочка» → сумма, место, вид.
//
// Уведомления собирает Android (BankNotifications.kt) — пуши банковских
// приложений и SMS. Форматы у банков разные и меняются, поэтому разбор не
// привязан к банку: ищем вид движения по словам, сумму — первую денежную, не
// считая остатка («Баланс», «Доступно»), место — то, что осталось, когда
// убраны служебные куски (карта, время, остаток).
//
// Чего не понимаем — не предлагаем: лучше промолчать, чем подсунуть трату,
// которой не было. Отказы и коды подтверждения отбрасываются сразу.

export type BankNotification = {
  package: string;
  nativeKey?: string;
  grouped?: boolean;
  app: string;
  title: string;
  text: string;
  /** Когда пришло, мс с 1970. */
  at: number;
};

export type BankSuggestion = {
  /** Устойчивый ключ: одно и то же уведомление — одно предложение. */
  id: string;
  type: "EXPENSE" | "INCOME";
  amount: number;
  /** Где — как написал банк; пусто, если не разобрать. */
  merchant: string;
  /** Последние цифры карты или счёта, если есть. */
  card: string | null;
  /** День по часам телефона, YYYY-MM-DD. */
  date: string;
  at: number;
  app: string;
  /** Исходный текст — показать, откуда взялось. */
  source: string;
  /** Несколько сумм или неоднозначное направление — сверить перед записью. */
  review?: boolean;
  /** Для повторной проверки очереди после обновления правил. */
  parserVersion?: number;
  possibleTransfer?: boolean;
  alternateAmount?: number;
  origin?: string;
  fingerprint?: string;
  /** Статья, которую назвал источник сам (Лоли: «на продукты»). */
  category?: string;
};

// Read the entire numeric token before interpreting separators. Never accept
// the tail of a malformed amount as a smaller, apparently valid purchase.
const MONEY = String.raw`(?<!\d)(?<!\d[.,])(\d+(?:[.,]\d+)*|\d{1,3}(?: \d{3})+(?:[.,]\d{1,2})?)\s*(?:₽|руб(?:\.|лей|ля|ль)?(?![а-яё])|р\.?(?![а-яё])|ru[br](?![a-z]))`;
const AMOUNTS = new RegExp(MONEY, "gi");

const EXPENSE =
  /плат[её]ж|покупк|оплат|списан|спис\.|снятие|выдача налич|перевод(?! от)|(?:^|\s)расход(?![а-яё])|payment|purchase|debit/i;
const INCOME =
  /внесение налич|зачислен|пополнен|поступлен|поступил|вам перевели|возврат|возвращ[её]н|к[еэ]шб[еэ]к|cashback|refund/i;
const REFUND = /возврат|возвращ[её]н|refund/i;
const INCOMING = /(?:входящий|поступил|получен|зачислен) перевод|перевод (?:получен|поступил)|зачислен(?:о|а|ы)? на (?:карту|сч[её]т)/i;
// Маска и платёжная система могут стоять между «с моей карты» и «на мою карту».
// Оба притяжательных местоимения обязательны для пары, иначе нужен получатель.
const OWN_TRANSFER =
  /перевод[^;]*?(?:со? (?:вашего|вашей|моего|моей|своего|своей) (?:сч[её]та|карты)[^;]{0,80}? на (?:вашу?|сво[йю])|на мо[йю]) (?:сч[её]т|карт)/i;
// Входящий «перевод 500р от Ивана» не равнозначен «по договору от ...».
// Разрешаем перед «от» только сумму и служебные слова, не произвольное назначение.
const SENDER = new RegExp(
  String.raw`перевод(?: по (?:номеру телефона|карте|реквизитам))?(?: (?:по |через )?сбп)?(?: на (?:карту|сч[её]т)(?: [*•]\d{4})?)?(?: (?:на сумму )?[+]? *` + MONEY +
  String.raw`\.?)?(?: (?:по |через )?сбп)? от (?=[а-яёa-z«"+])`, "i"
);
// Слова, при которых это точно трата, даже если где-то рядом «от».
const SPENT = /покупк|оплат|списан|спис\.|снятие|выдача налич|payment|purchase|debit/i;
// Не трата и не доход: отказ, код, недостаточно средств, «ожидается».
const SKIP =
  /отмен[её]н|отмена|не\s+(?:выполн|состоял|провед|соверш|успеш|удал(?:ся|ось|ась|ись)|прош(?:[её]л|л))|неуспеш|между\s+(?:своими|моими|вашими|собственными)\s+(?:сч[её]т|карт)|себе(?![а-яё])|на\s+сво[йю]\s+(?:сч[её]т|карт)|cancelled|canceled|failed|отказ|отклон|недостаточно|(?<![а-яё])код(?![а-яё])|парол|code|password|declined|предодобр|кредитн(?:ый|ого) лимит/i;
const EXTRA_FAILURE = /не удалось (?:отправить (?:вам )?(?:электронный )?чек|начислить бонусы)(?![а-яё])/gi;
const NOT_SETTLED =
  /не (?:был[аио]? )?(?:списан|зачислен|подтвержд|заверш|оплачен|перевед[её]н|обработан|выполн|произош|провед)|подтвердите|для подтверждения|никому не сообщ|(?:запрос|заявка) на (?:перевод|оплат)|в обработке|заблокирован|буд(?:ет|ут) (?:списан|зачислен|выполн|перевед)|ожидается|предстоит|запросил[аи]? перевод|попытка (?:списания|перевода|оплаты)|\b(?:pending|rejected|unsuccessful|not approved|otp|pin|cvv|cvc)\b/i;
const OFFER =
  /покупк[аиу]? от \d|внесите оплату|оплатите|успейте|получите к[еэ]шб[еэ]к|при оплате от|потратьте|поступило предложение|доступна покупка|в рассрочку до|действует скидка|скидка [\d.,]+% на покупк|к[еэ]шб[еэ]к до \d/i;
// Убираем стандартный хвост из названия продавца. Коды и пароли фильтруем
// по исходному сообщению, даже если они оказались после предупреждения.
const DISCLAIMER = /если (?:(?:вы )?не совершали|(?:эту )?операцию совершили не вы).*$/i;
const UNCONFIRMED =
  /(?:к оплате|подтвердить оплату|не хватило|заявка на возврат|не поступил|приостановлен|буд(?:ет|ут) (?:произвед|обработан|возвращ)|возврат[^;]{0,40} в течение)/i;
// Сопоставляем только коды рядом с числом, иначе название магазина может
// совпасть с кодом валюты. Старый WebView без списка трактует любой код осторожно.
const iso = Intl.supportedValuesOf?.("currency");
const codes = iso?.filter(code => code !== "RUB" && code !== "RUR").join("|") || "(?!RU[BR])[A-Z]{3}";
const FOREIGN = new RegExp(
  String.raw`\d\s*(?:[€$£¥₸₺₴₹₼֏₾₿]|(?:` + codes +
  String.raw`)(?![a-z])|доллар|евро|юан|тенге|гривен|грн|бел[.]? руб)|(?:[€$£¥₸₺₴₹₼֏₾₿]|(?<![a-z])(?:` +
  codes + String.raw`))\s*[-+−]?\s*\d`, "i"
);
const PAN = /(?<!\d)(?:\d[ -]?){12,19}\d(?!\d)/g;
// Перед суммой «12:45 500 ₽» минуты выглядят как разряд тысяч. Убирать
// метки времени нужно до поиска денег, сохраняя исходный текст для сверки.
const DATE_TIME =
  /\b(?:\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}(?:[-/.](?:\d{4}|\d{2}))?)(?=[T ]\d)|(?:\b|T)\d{1,2}:\d{2}(?::\d{2}(?:[.,]\d+)?)?(?:Z|[+−-]\d{2}:?\d{2})?\b|(?:UTC|GMT|МСК|MSK)\s*[+−-]\s*\d{1,2}(?::?\d{2})?\b/gi;
// Куски, которые не место: остаток, карта, время, дата.
const BALANCE = new RegExp(
  String.raw`(?:собственных средств|осталось|баланс|доступно|остаток(?: лимита)?|ост\.?|бал\.?|balance|available)(?: (?:средств|денег|для покупок|для снятия|для оплаты|к снятию|к оплате))?(?: (?:по |на )?(?:карт[ые]|сч[её]т[еу]?|card)(?: [*•·…хx-]* *\d{4})?)?\s*[:=]?\s*[-+−]?\s*` + MONEY,
  "gi"
);
const CARD =
  /(?:карт(?:ой|[аыеу])?|сч[её]т|сч\.?|card|mir|мир|visa|ecmc|mc|maestro|mastercard)\s*[*•·.…\-хx]*\s*(\d{4})(?!\d)|[*•·…]{1,4}\s?(\d{4})(?!\d)/i;
const CARD_AT_END = new RegExp("(?:" + CARD.source + ")$", "i");

function toNumber(token: string): number {
  const raw = token.replace(/ /g, "");
  if (/^\d+(?:[.,]\d{1,2})?$/.test(raw)) return Number(raw.replace(",", "."));
  if (/^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/.test(raw)) return Number(raw.replace(/,/g, ""));
  if (/^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(raw)) return Number(raw.replace(/\./g, "").replace(",", "."));
  return NaN;
}

function dayOf(at: number): string {
  const date = new Date(at);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function hash(text: string): string {
  let value = 5381;
  for (let index = 0; index < text.length; index += 1) {
    value = ((value << 5) + value + text.charCodeAt(index)) | 0;
  }
  return (value >>> 0).toString(36);
}

/** Место: что осталось от текста без суммы, карты, остатка, времени и слов банка. */
function merchantOf(text: string, amountMatch: string): string {
  let rest = text.replace(BALANCE, " ");
  rest = rest.replace(amountMatch, " | ").replace(AMOUNTS, " ").replace(/\d+\s*коп(?:\.|ейк[аи]|еек)?/gi, " ");
  rest = rest
    .replace(new RegExp(CARD.source, "gi"), " ")
    .replace(/\b\d{1,2}[.:]\d{2}(?:[.:]\d{2,4})?\b/g, " ")
    .replace(
      /покупка|оплата|списание|спис\.|снятие|выдача наличных|зачислени[ея]|зачислен[аоы]?|пополнение|поступление|перевод от|возврат|успешно|по карте|на карту|картой|в магазине|магазин|на сумму|сумма|payment|purchase|кэшбэк/gi,
      " "
    );
  // Место — ближайший осмысленный кусок после суммы, иначе до неё.
  const [before, after = ""] = rest.split("|");
  const clean = (part: string) =>
    part
      .split(/[.;\n]|,\s/)
      .map((piece) =>
        piece
          .replace(/\s+/g, " ")
          .replace(/^[\s,:\-–—«"]+|[\s,:\-–—»"]+$/g, "")
          // «от Ивана И.» — место (вернее, человек) без предлога.
          .replace(/^от\s+/i, "")
      )
      .filter(
        (piece) => /[a-zа-яё]{2,}/i.test(piece) && !/^(?:в|на|от|с|по|за|rub|rur|руб)$/i.test(piece)
      );
  const candidate = clean(after)[0] ?? clean(before).pop() ?? "";
  return candidate.slice(0, 60);
}

// Strip invisible format marks before parsing words and numbers, including
// bank-generated bidi and zero-width separators.
export function bankSecret(text: string) {
  return /(?:(?<![а-яё])код(?![а-яё])|пин(?![а-яё])|пин[- ]?код|введите|никому не (?:говор|назыв|переда|сообщ)|не делитесь|для завершения|одноразов|подтверждени[ея] (?:покупки|операции)|(?<![a-z])(?:otp|pin|cvc2?|cvv2?)(?![a-z]))/i.test(text.replace(/\p{Cf}/gu, ""));
}

function operationDate(text: string, at: number) {
  // A decimal price is not a date. Require a following number for DD.MM.
  const d = /(?:^|\s)(?:(20\d\d)-(\d\d)-(\d\d)|(\d\d)[./](\d\d)(?:[./]((?:20)?\d\d)|(?= +[-+−]?\d)))(?=$|[\s,T])/i.exec(text);
  if (!d) return null;
  const received = new Date(at);
  const year = d[1] ?? d[6];
  const month = Number(d[2] ?? d[5]) - 1;
  const day = Number(d[3] ?? d[4]);
  const date = new Date(year ? Number(year) + (year.length === 2 ? 2000 : 0) : received.getFullYear(), month, day);
  if (!year && date.getTime() > at) date.setFullYear(date.getFullYear() - 1);
  received.setHours(0, 0, 0, 0);
  // Short dates have no year. Never infer a purchase nearly a year ago
  // from a date just ahead of delivery, but keep the previous statement cycle.
  received.setDate(received.getDate() - 90);
  return date.getMonth() === month && date.getDate() === day && date.getTime() <= at &&
    date >= received ? dayOf(date.getTime()) : dayOf(at);
}

// A bank can append reward terms or a hypothetical refund to a posted charge.
// Ignore that clause for amount and timing only. Refusals, credentials and
// cancellations anywhere in the original message must still take precedence.
const REWARD = /(?:^|[\s.;,!?])(?:баллы|бонусы|к[еэ]шб[еэ]к[а]?|cashback|reward points|(?:начислени[ея]|зачислени[ея]) (?:баллов|бонусов|к[еэ]шб[еэ]ка))(?![а-яёa-z])/i;
const OPTIONAL_REFUND = /(?:^|[\s.;,!?])(?:(?:возможен|возможный|возможность|можно оформить|доступен) (?:частичн[а-яё]+ )?возврат|(?:possible|eligible for a) (?:partial )?refund)/i;
const EVENT = /плат[её]ж|списан|операци|перевод|оплат|покупк|возврат|payment|purchase|transfer|refund/i;
const PENDING = /обрабатыва(?:ется|ются|ем|ют|ет|ю)|(?:в|на) обработк[еу]|в процессе|ид[её]т обработка|проверяется|в ожидании|на рассмотрении|на проверке|на исполнении|в очеред[ьи]|в работе|выполняется|исполняется|рассматривается|(?:принят|передан|отправлен|направлен|поставлен|взят)[аоы]? (?:банком |в банк )?(?:в работу|к (?:исполнению|обработке|рассмотрению|проверке|выполнению)|на (?:исполнение|обработку|рассмотрение|проверку|выполнение|подтверждение|согласование|модерацию))|приостановлен|зарезервир|отложен|ожидани[ея]|ожидает|запланир|не (?:был[аио]? )?(?:подтвержд|обработан|принят)|\b(?:processing|being processed|pending|queued|in progress|under review|on hold|authorization hold|not completed|not processed)\b/i;
const FUTURE = /(?:^|[^а-яё])(?:послезавтра|завтра|предстоящ[а-яё]*|спишем|спишется|спишутся|будет автоплат[её]ж)(?![а-яё])|\btomorrow\b/i;
const ERROR = /(?:^|[^а-яё])(?:ошибк[аиу]|сбой|неуспех)(?![а-яё])|\b(?:error|failure)\b/i;
// Extract the operation before looking up its amount or direction. A cashback
// credited by itself is an income, not a trailing reward on a purchase.
function principalText(text: string) {
  const reward = text.search(REWARD);
  const refund = text.search(OPTIONAL_REFUND);
  const suffix = reward < 0 ? refund : refund < 0 ? reward : Math.min(reward, refund);
  if (suffix < 0) return text;
  const first = text.slice(0, suffix).trim();
  return new RegExp(MONEY, "i").test(first) && EXPENSE.test(first) ? first : text;
}

// A reward can have its own timing and status. Reopen the operation context
// for any new financial event, even without punctuation. "За покупку" is a
// reference to the original purchase rather than a new event.
function operationStatus(text: string, principal: string) {
  if (text === principal) return principal;
  const clauses = text.slice(principal.length).split(/[;!?]+|[.,](?!\d)/);
  const events = clauses.map(clause => {
    const reward = REWARD.exec(clause);
    if (!reward) return clause;
    const tail = clause.slice(reward.index + reward[0].length)
      .replace(/(?:за|по) (?:эту |этой )?(?:покупк[уе]|оплат[уе]|плат[её]ж[у]?|операци[юи]|перевод[у]?)(?![а-яё])|for (?:the )?(?:purchase|payment)/gi, " ");
    // With no separator a status can precede the event ("обрабатываем
    // платёж"). If both appear, do not assume the status belongs to points.
    return clause.slice(0, reward.index) + (EVENT.test(tail) ? " " + tail : "");
  });
  return [principal, ...events].join(" ");
}

export function pendingBankOperation(text: string): boolean {
  return PENDING.test(operationStatus(text, principalText(text)));
}

export function parseBankNotification(item: BankNotification, onUnknown?: () => void): BankSuggestion | null {
  const parts = [item.title, item.text].map(v => v.replace(/\p{Cf}/gu, "").replace(/\s+/g, " ").trim()).filter(Boolean);
  const source = parts.join(". ");
  const original = parts.join(" ");
  const combined = principalText(original);
  const ancillary = original !== combined;
  const status = operationStatus(original, combined);
  if (bankSecret(original) || ERROR.test(original) || FUTURE.test(status) || PENDING.test(status) ||
      (ancillary && (NOT_SETTLED.test(status) || UNCONFIRMED.test(status))) ||
      /аннулиров|подтвердить|\b(?:reversed|voided)\b/i.test(original) ||
      (ancillary && /не (?:был[аио]? )?(?:списан|заверш|оплачен|провед|одобр|исполн)|холд(?![а-яё])|не удалось (?:списать|оплатить|провести)|not (?:completed|approved|processed)/i.test(original)) ||
      (!ancillary && /(?:возможен|доступен|возможный) (?:частичн[а-яё]+ )?возврат|possible (?:partial )?refund/i.test(combined))) return null;
  if (/(?:требуется|нужно|необходимо) подтверждение|через (?:\d+ )?(?:недел|месяц|день|дня|дней|час|минут)|\b(?:scheduled|confirmation required)\b/i.test(combined)) return null;
  if (/не (?:был[оаи]? )?(?:одобр|исполн|произвед|разреш)|запрошен|холд(?![а-яё])|напоминаем об? |поступят|поступит|оформлен[ао]? возврат|возврат.{0,50}оформлен/i.test(combined)) return null;
  if (!source || !Number.isFinite(new Date(item.at).getTime()) ||
      SKIP.test(source.replace(EXTRA_FAILURE, "").replace(/если (?:вы )?не совершали/gi, "")) || NOT_SETTLED.test(combined) ||
      UNCONFIRMED.test(combined) || OFFER.test(combined)) return null;
  // Точка между заголовком и телом нужна только для отображения и старого
  // ключа. В сообщении «Перевод» / «500 RUB. от Ивана» это одна фраза.
  // An attached short offset and a signed amount may look identical. Never
  // concatenate the offset with the next group or allow one-tap recording.
  const shortZone = /(\d{1,2}:\d{2}(?::\d{2}(?:[.,]\d+)?)?)[+−-](?:0?\d|1[0-4])(?= +\d)/;
  // In "10:00-1200,45 ₽", -1200 is money, not a time zone. Detach
  // signed amounts before stripping ISO offsets so cents never stand alone.
  const normalize = (s: string) => s
    .replace(/(:\d{2}(?:[.,]\d+)?)([+−-])(?=[1-9]\d{3}(?:[.,]\d{1,2})? *(?:₽|р|ru[br]))/gi, "$1 $2")
    .replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:[.,]\d+)?)?[+−-]\d{2}:?\d{2}\b/gi, " ")
    .replace(/(:\d{2}(?:[.,]\d+)?)([+−-])(?=\d{4}(?:[.,]\d{1,2})? *(?:₽|р|ru[br]))/gi, "$1 $2")
    .replace(/(?<!:)(\b\d{1,2}:\d{2})([+−-])(?=[1-9]\d? \d{3}(?:[.,]\d{1,2})? *(?:₽|р|ru[br]))/gi, "$1 $2")
    .replace(shortZone, "$1 ").replace(DATE_TIME, " ").replace(/(?<=\d)['’ʼ](?=\d)/g, " ");
  const phrase = normalize(combined).replace(/\s+/g, " ").trim();
  if (/срок оплаты|не требуется|(?:списани[ея]|оплат[аы]|возврат|плат[её]ж)[^;]{0,65}(?:завтра|через \d+ (?:дн|ден|час|мин|нед))/i.test(phrase)) return null;
  const transfer = /перевод/i.test(phrase);
  const sender = SENDER.test(phrase);
  const transferIn = sender || (transfer && (INCOMING.test(phrase) || /вам перевод|(?:^|[\s:])\+\s*\d[\d .,]*\s*(?:₽|р|ru[br])/i.test(phrase)));
  const possibleTransfer = /снятие|выдача налич|внесение налич|между (?:счетами|счётами|картами)|со? сво(?:его|ей) (?:карт|сч[её]т)|с [*•]\d{4} на [*•]\d{4}/i.test(phrase);
  if (!sender && OWN_TRANSFER.test(phrase)) return null;
  // «Перевод 500р от Ивана» — деньги пришли, хотя слово «перевод» есть и у трат.
  const expense = EXPENSE.test(phrase) && !(transferIn && !SPENT.test(phrase));
  const income = INCOME.test(phrase) || transferIn;
  // Distinguish invalid or unwanted alerts from an unrecognized format.
  // Only the latter should remain in the encrypted Android inbox for review.
  function unknown(): null {
    onUnknown?.();
    return null;
  }
  if (!expense && !income) return unknown();
  // «Возврат покупки» — деньги назад. «Покупка ... возврат до 10%» — трата.
  const refund = phrase.search(REFUND);
  const returning = refund >= 0 && (!expense || refund < phrase.search(EXPENSE));
  let type: BankSuggestion["type"] =
    income && (!expense || returning) ? "INCOME" : "EXPENSE";

  const safe = source.replace(PAN, digits => "*" + digits.replace(/\D/g, "").slice(-4));
  // Маскирование не должно превращать слишком длинную сумму в допустимые
  // последние четыре цифры. Считаем по исходнику, показываем безопасную копию.
  const withoutDate = normalize(principalText(source));
  const withoutBalance = withoutDate.replace(BALANCE, " ");
  const amounts = [...withoutBalance.matchAll(AMOUNTS)];
  const principal = amounts.filter(m => !/(?:комиссия|сбор|бонусы|ндс|к[еэ]шб[еэ]к|cashback)\s*[:=]?\s*$/i.test(withoutBalance.slice(0, m.index)));
  const inPoints = (m: RegExpMatchArray) =>
    /^\s*(?:в )?(?:балл|бонус|points)/i.test(withoutBalance.slice(m.index! + m[0].length));
  const partialRefund = amounts.find(m => !inPoints(m) &&
    /(?:возврат|возвращено|refund)(?: на (?:карту|сч[её]т)(?: [*•]\d{4})?)?(?: на сумму)?\s*[:=]?\s*$/i.test(withoutBalance.slice(0, m.index)));
  const money = amounts.length > 1 ? partialRefund ?? principal[0] : amounts[0];
  if (partialRefund && amounts.length > 1) type = "INCOME";
  if (!money) return unknown();
  if (inPoints(money)) return null;
  const prefix = withoutBalance.slice(0, money.index);
  if (/возврат до |возможен возврат|условия возврата/i.test(prefix)) return null;
  if (/\d $/.test(prefix) && !CARD_AT_END.test(prefix.trimEnd())) return unknown();
  // Сумма в валюте, а в рублях указан только курс или комиссия.
  if (FOREIGN.test(prefix) && !/(?:списан[оы]?|зачислен[оы]?|эквивалент|итого)\s*[:=]?\s*[-+−]?\s*$/i.test(prefix)) return null;
  const cents = /^\s*(\d+)\s*коп(?:\.|ейк[аи]|еек)?(?![а-яё])/i.exec(withoutBalance.slice(money.index! + money[0].length));
  const main = toNumber(money[1]);
  if (cents && (cents[1].length > 2 || !Number.isInteger(main))) return unknown();
  const amount = cents ? (main * 100 + Number(cents[1])) / 100 : main;

  // «Зачисление на карту 1000 ₽» не содержит номера карты.
  const card = CARD.exec(safe.replace(AMOUNTS, " "));
  const merchant = merchantOf(normalize(principalText(safe)).replace(DISCLAIMER, ""), money[0]);
  // A short timezone and a signed amount can be indistinguishable. Present
  // both readings instead of silently recording a clipped three-digit tail.
  const signed = /\d{1,2}:\d\d:\d\d(?:[.,]\d+)?([+−-])([1-9]\d?) (\d{3}(?: \d{3})*(?:[.,]\d{1,2})?)\s*(?:₽|р|ru[br])/i.exec(combined);
  const larger = signed ? toNumber(signed[2] + signed[3]) : amount;
  const preferLarger = Boolean(signed &&
    (signed[1] === "+" ? type === "INCOME" : type === "EXPENSE") && amount === toNumber(signed[3]));
  const chosen = preferLarger ? larger : amount;
  if (!(chosen > 0) || chosen > 100_000_000) return unknown();
  const reportedDate = operationDate(combined, item.at);
  const date = reportedDate ?? dayOf(item.at);
  const review = ancillary || possibleTransfer || Boolean(item.grouped) || reportedDate !== null ||
    /\d{2}[./]\d{2}[./]20\d\d|20\d\d-\d\d-\d\d/.test(combined) ||
    (income && /[-−]\s*\d/.test(prefix) && !expense) ||
    amounts.length > 1 || shortZone.test(source) || (income && expense && !returning) ||
    (transfer && (!sender || / от \+| от \d| (?:договор|поручени|заявк)/i.test(phrase))) ||
    FOREIGN.test(withoutBalance) || /^\d{1,3}[.,]\d{3}$/.test(money[1]);
  return {
    id: hash(`${item.package}|${item.at}|${source}${item.nativeKey ? "|" + item.nativeKey : ""}`),
    origin: item.package,
    fingerprint: hash(`${item.package}|${type}|${preferLarger ? larger : amount}|${date}|${card?.[1] ?? card?.[2] ?? ""}`),
    possibleTransfer,
    type,
    amount: chosen,
    alternateAmount: larger !== amount && amount > 0 && signed && amount === toNumber(signed[3]) ? (preferLarger ? amount : larger) : undefined,
    merchant: merchant === item.app || merchant === "Банк" ? "" : merchant,
    card: card ? (card[1] ?? card[2] ?? null) : null,
    date,
    at: item.at,
    app: item.app,
    source: safe.slice(0, 300),
    parserVersion: 21,
    review
  };
}
