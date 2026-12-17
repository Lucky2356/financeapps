/**
 * The look both add buttons share — the round one on the phone bar and the
 * floating one on the desktop. It is the only solid accent fill in the system,
 * and the ring is what keeps it legible: a plain circle dissolved into whatever
 * table or chart it happened to land on, while a ring in the surrounding colour
 * cuts a clean hole around it in either theme.
 *
 * Нажатие слегка вдавливает кнопку, а «+» под мышью поворачивается на
 * четверть — кнопка отзывается раньше, чем откроется окно.
 */
export const FAB_RING =
  "items-center justify-center rounded-full bg-primary text-primary-foreground shadow-sm ring-2 ring-background transition-[filter,transform] duration-200 hover:brightness-110 active:scale-95 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-ring";
