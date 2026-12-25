import { Accordion, Button, List, Stack, Text } from "@mantine/core";
import { IconCircleCheck, IconDeviceMobileDown } from "@tabler/icons-react";
import { useState } from "react";
import { Callout } from "@/components/page/Callout";
import { Card } from "@/components/page/Card";
import { Page } from "@/components/page/Page";
import { type MessageKey, useT } from "@/lib/i18n";
import {
  type InstallPlatform,
  installPlatform,
  isInstalledApp,
  promptInstall,
  useInstallState,
} from "@/lib/pwa/installPrompt";

const PLATFORMS: readonly InstallPlatform[] = ["ios", "android", "desktop"];
const STEPS: Record<InstallPlatform, readonly MessageKey[]> = {
  ios: [
    "shell.install.ios.step1",
    "shell.install.ios.step2",
    "shell.install.ios.step3",
    "shell.install.ios.step4",
  ],
  android: [
    "shell.install.android.step1",
    "shell.install.android.step2",
    "shell.install.android.step3",
  ],
  desktop: ["shell.install.desktop.step1", "shell.install.desktop.step2"],
};
const TITLES: Record<InstallPlatform, MessageKey> = {
  ios: "shell.install.ios.title",
  android: "shell.install.android.title",
  desktop: "shell.install.desktop.title",
};

/**
 * How to put the app on the device: the browser's own install dialog when the browser has offered it (Chrome and
 * Edge), and short steps for each kind of device, the person's own first. Safari on iPhone and iPad offers no
 * dialog at all, so the steps are the only way there. A web app installs from the browser; there is no store
 * listing to point at.
 */
export function InstallAppPage() {
  const t = useT();
  const { canPrompt, installed } = useInstallState();
  const [declined, setDeclined] = useState(false);
  const platform = installPlatform();
  const ordered = [platform, ...PLATFORMS.filter((p) => p !== platform)];
  const done = installed || isInstalledApp();

  return (
    <Page title={t("shell.install.title")} sub={t("shell.install.sub")} width="form">
      {done ? (
        <Callout icon={IconCircleCheck} data-install="installed">
          {t("shell.install.installed")}
        </Callout>
      ) : canPrompt ? (
        <Card>
          <Stack gap="sm" align="flex-start">
            <Text size="sm">{t("shell.install.promptBody")}</Text>
            <Button
              leftSection={<IconDeviceMobileDown size={16} stroke={1.75} />}
              onClick={() =>
                void promptInstall().then((outcome) => setDeclined(outcome === "dismissed"))
              }
            >
              {t("shell.install.button")}
            </Button>
          </Stack>
        </Card>
      ) : declined ? (
        <Callout>{t("shell.install.declined")}</Callout>
      ) : null}

      <Card title={t("shell.install.stepsTitle")} description={t("shell.install.stepsSub")}>
        <Accordion defaultValue={platform} variant="separated">
          {ordered.map((kind) => (
            <Accordion.Item key={kind} value={kind} data-platform={kind}>
              <Accordion.Control>{t(TITLES[kind])}</Accordion.Control>
              <Accordion.Panel>
                <List type="ordered" spacing="xs" size="sm">
                  {STEPS[kind].map((step) => (
                    <List.Item key={step}>{t(step)}</List.Item>
                  ))}
                </List>
              </Accordion.Panel>
            </Accordion.Item>
          ))}
        </Accordion>
      </Card>
    </Page>
  );
}
