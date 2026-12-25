import { Avatar, Title } from "@mantine/core";
import type { ReactNode } from "react";
import { initialOf, useBrand } from "@/lib/brand";
import s from "./AuthCard.module.css";
import { authAside } from "./authFrame";

/**
 * The one frame every signed-out page shares (sign in, register, verify the email, forgot the password): the stone
 * ground of the app, a 400px card with a hairline and the lightest shadow, the workspace's logo, a title that names
 * the action, what the page asks for, a full-width primary pill, and one link under the card to the page beside it.
 * A product that names a panel of its own (`setAuthAside`) gets the split frame instead: its panel on the left, the
 * form on the right without a card.
 */
export function AuthCard({
  mark,
  title,
  subtitle,
  children,
  footer,
}: {
  /** A mark above the title for a page that reports an outcome (a check once a link was sent). */
  mark?: ReactNode;
  /** The action the page is for ("Sign in", "Register"), as its heading. */
  title: string;
  /** One line under the title: what to do, or where a code was sent. */
  subtitle?: ReactNode;
  children: ReactNode;
  /** The way to the page beside this one, under the card. */
  footer?: ReactNode;
}) {
  const name = useBrand((st) => st.name);
  const logo = useBrand((st) => st.logo);
  const icon = useBrand((st) => st.icon);
  const Aside = authAside();
  const column = (
    <main className={s.column}>
      <div className={s.brand} data-split-brand={Aside ? true : undefined}>
        {logo ? (
          <img className={s.logo} src={logo} alt={name} />
        ) : (
          <>
            <Avatar
              src={icon || undefined}
              alt=""
              size={36}
              radius={9}
              color="gray"
              variant="light"
              fw={600}
            >
              {initialOf(name)}
            </Avatar>
            <span className={s.name}>{name}</span>
          </>
        )}
      </div>
      <section className={s.card} data-split={Aside ? true : undefined}>
        {mark ? <div className={s.mark}>{mark}</div> : null}
        <Title order={1} className={s.title}>
          {title}
        </Title>
        {subtitle ? <p className={s.subtitle}>{subtitle}</p> : null}
        <div className={s.body}>{children}</div>
      </section>
      {footer ? <div className={s.footer}>{footer}</div> : null}
    </main>
  );
  if (Aside) {
    return (
      <div className={s.split}>
        <aside className={s.aside} data-auth-aside>
          <Aside />
        </aside>
        <div className={s.formSide}>{column}</div>
      </div>
    );
  }
  return <div className={s.ground}>{column}</div>;
}
