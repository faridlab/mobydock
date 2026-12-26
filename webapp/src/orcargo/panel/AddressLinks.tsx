import { IconExternalLink } from "@tabler/icons-react";
import s from "../page.module.css";
import { type Address, href, stateOf } from "./states";

/** One address as a link, with its state in words when it is not well. */
export function AddressLink({ one }: { one: Address }) {
  return (
    <span className={s.address}>
      <a className={s.alertLink} href={href(one)} target="_blank" rel="noreferrer">
        {one.url}
        <IconExternalLink size={14} stroke={1.8} aria-hidden />
      </a>
      {one.state === "works" ? null : (
        <span className={s.quiet}> ({stateOf(one).word.toLowerCase()})</span>
      )}
    </span>
  );
}
