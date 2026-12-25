import { type ReactNode, useState } from "react";
import { useWidth } from "../save/useWidth";
import s from "./parts.module.css";

/**
 * The width of its own room under which `Columns` puts the side column under the main one. It is the columns'
 * own width, not the window's, so a screen beside the record panel stacks as a small window does.
 */
export const COLUMNS_STACK_BELOW = 760;

/**
 * A record's own screen in two columns: the main one takes the room, the side one keeps a fixed width (320px by
 * default) for who and where (a buyer, an address, documents). Under `COLUMNS_STACK_BELOW` of its own width the
 * side column goes under the main one. Each column is a stack of cards 16px apart. The layout is exposed as
 * `data-columns="1|2"`.
 */
export function Columns({
  main,
  aside,
  asideWidth = 320,
}: {
  main: ReactNode;
  aside: ReactNode;
  asideWidth?: number;
}) {
  const [element, setElement] = useState<HTMLDivElement | null>(null);
  const width = useWidth(element);
  const two = width >= COLUMNS_STACK_BELOW;
  return (
    <div
      ref={setElement}
      className={s.columns}
      data-columns={two ? 2 : 1}
      style={{ ["--bb-aside-width" as string]: `${asideWidth}px` }}
    >
      <div className={s.column}>{main}</div>
      <div className={s.column}>{aside}</div>
    </div>
  );
}
