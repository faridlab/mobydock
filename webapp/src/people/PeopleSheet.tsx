import { useMediaQuery } from "@mantine/hooks";
import type { ReactNode } from "react";
import { BottomSheet } from "@/components/BottomSheet";
import { PHONE_QUERY } from "@/components/page/StickyActionBar";
import { Sheet } from "@/components/Sheet";

/** A dialog on a wide screen and a sheet rising from the bottom on a phone, so a form is reachable by thumb. */
export function PeopleSheet({
  opened,
  onClose,
  title,
  footer,
  children,
}: {
  opened: boolean;
  onClose: () => void;
  title: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const phone = useMediaQuery(PHONE_QUERY, false, { getInitialValueInEffect: false });
  if (phone) {
    return (
      <BottomSheet opened={opened} onClose={onClose} title={title} footer={footer}>
        {children}
      </BottomSheet>
    );
  }
  return (
    <Sheet opened={opened} onClose={onClose} title={title} footer={footer} size={460}>
      {children}
    </Sheet>
  );
}
