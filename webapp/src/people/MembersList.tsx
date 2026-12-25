import { ActionIcon, Menu } from "@mantine/core";
import { IconDots, IconShieldCheck } from "@tabler/icons-react";
import { EmptyState, Mark } from "@/components/primitives";
import type { PeopleMember } from "@/lib/api/adapters/types";
import { formatDate, formatRelative } from "@/lib/format";
import { useLocale, useT } from "@/lib/i18n";
import { initialsOf } from "@/lib/initials";
import { roleLabel } from "./config";
import s from "./people.module.css";
import type { MemberAbilities } from "./rules";

/** One person's row: who they are, their role, when they joined and last signed in, and what may be done to them. */
function MemberRow({
  member,
  isYou,
  abilities,
  onChangeRole,
  onRemove,
  onLeave,
}: {
  member: PeopleMember;
  isYou: boolean;
  abilities: MemberAbilities;
  onChangeRole: () => void;
  onRemove: () => void;
  onLeave: () => void;
}) {
  const t = useT();
  const language = useLocale();
  const any = abilities.changeRole || abilities.remove || abilities.leave;
  return (
    <li className={s.row} data-member={member.userId}>
      <Mark mono={false} size={40}>
        {initialsOf(member.name, "?")}
      </Mark>
      <div className={s.who}>
        <div className={s.name}>
          <span>{member.name}</span>
          {isYou ? <span className={s.role}>{t("people.member.you")}</span> : null}
        </div>
        <div className={s.email}>{member.email}</div>
      </div>
      <div className={s.roleCell}>
        <span
          className={`${s.role} ${member.isOwner ? s.roleOwner : ""}`}
          data-role={member.role ?? ""}
        >
          {member.isOwner
            ? t("people.member.owner")
            : member.role
              ? roleLabel(member.role, language)
              : t("people.member.noRole")}
        </span>
        {member.twoFactor === null ? null : (
          <div className={s.factor} data-two-factor={member.twoFactor ? "on" : "off"}>
            {member.twoFactor ? <IconShieldCheck size={14} aria-hidden /> : null}
            {member.twoFactor ? t("people.member.twoFactorOn") : t("people.member.twoFactorOff")}
          </div>
        )}
      </div>
      <div className={`${s.meta} ${s.metaCell}`}>
        <div>
          {member.joinedAt
            ? t("people.member.joined", { date: formatDate(member.joinedAt) })
            : null}
        </div>
        <div>
          {member.lastLoginAt
            ? t("people.member.lastSeen", { when: formatRelative(member.lastLoginAt) })
            : t(
                member.lastLoginAt === null
                  ? "people.member.neverSeen"
                  : "people.member.lastSeenUnknown",
              )}
        </div>
      </div>
      <div className={s.actions}>
        {any ? (
          <Menu position="bottom-end" withinPortal>
            <Menu.Target>
              <ActionIcon
                variant="subtle"
                color="gray"
                aria-label={t("people.action.menu", { name: member.name })}
              >
                <IconDots size={18} />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              {abilities.changeRole ? (
                <Menu.Item onClick={onChangeRole}>{t("people.action.changeRole")}</Menu.Item>
              ) : null}
              {abilities.remove ? (
                <Menu.Item color="red" onClick={onRemove}>
                  {t("people.action.remove")}
                </Menu.Item>
              ) : null}
              {abilities.leave ? (
                <Menu.Item color="red" onClick={onLeave}>
                  {t("people.action.leave")}
                </Menu.Item>
              ) : null}
            </Menu.Dropdown>
          </Menu>
        ) : null}
      </div>
    </li>
  );
}

export function MembersList({
  members,
  userId,
  abilitiesOf,
  onChangeRole,
  onRemove,
  onLeave,
}: {
  members: readonly PeopleMember[];
  userId: string;
  abilitiesOf: (member: PeopleMember) => MemberAbilities;
  onChangeRole: (member: PeopleMember) => void;
  onRemove: (member: PeopleMember) => void;
  onLeave: () => void;
}) {
  const t = useT();
  if (members.length === 0) return <EmptyState compact title={t("people.member.none")} />;
  return (
    <ul className={s.list} aria-label={t("people.tab.members")}>
      {members.map((member) => (
        <MemberRow
          key={member.id}
          member={member}
          isYou={member.userId === userId}
          abilities={abilitiesOf(member)}
          onChangeRole={() => onChangeRole(member)}
          onRemove={() => onRemove(member)}
          onLeave={onLeave}
        />
      ))}
    </ul>
  );
}
