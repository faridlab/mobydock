import {
  Alert,
  Badge,
  Button,
  Group,
  Card as MantineCard,
  Menu,
  Modal,
  Paper,
  Popover,
  SimpleGrid,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import { IconInfoCircle } from "@tabler/icons-react";
import { BottomSheet } from "@/components/BottomSheet";
import { LoadError } from "@/components/LoadError";
import { Card } from "@/components/page/Card";
import { EmptyState } from "@/components/primitives";
import { ApiError } from "@/lib/api/client";

const TONES = ["yellow", "accent", "green", "red", "ink"] as const;
const noop = () => {};

/**
 * Every surface a product's brand file reaches, on invented content, in one page (`look.fixture.html`).
 */
export function LookFixture({ modal, sheet }: { modal: boolean; sheet: boolean }) {
  return (
    <Stack p={24} gap={20} maw={1200} bg="var(--bb-bg)" mih="100vh">
      <Title order={2}>Tones</Title>
      <SimpleGrid cols={{ base: 1, sm: 2 }} spacing={12}>
        {TONES.slice(0, 4).map((c) => (
          <Alert key={c} color={c} variant="light" title={`A ${c} note`} icon={<IconInfoCircle />}>
            What a soft alert in this tone says.
          </Alert>
        ))}
      </SimpleGrid>
      {(["filled", "light", "outline"] as const).map((variant) => (
        <Group key={variant} gap={8}>
          {TONES.map((c) => (
            <Badge key={c} color={c} variant={variant}>
              {c}
            </Badge>
          ))}
          {TONES.map((c) => (
            <Button key={c} color={c} variant={variant} size="xs">
              {c}
            </Button>
          ))}
        </Group>
      ))}

      <Title order={2}>Cards</Title>
      <SimpleGrid cols={{ base: 1, sm: 2, md: 4 }} spacing={12}>
        <Paper p="md">
          <Text fw={600}>Paper</Text>
          <Text size="sm">Mantine's surface.</Text>
        </Paper>
        <MantineCard>
          <Text fw={600}>Mantine card</Text>
          <Text size="sm">Its default face.</Text>
        </MantineCard>
        <Card title="Page card" description="The engine's own card.">
          <Text size="sm">Body</Text>
        </Card>
        <div className="bb-detail-card">
          <div className="bb-detail-card-head">
            <h2>Detail card</h2>
          </div>
        </div>
      </SimpleGrid>

      <Title order={2}>Menus</Title>
      <Group gap={220} align="flex-start" mih={170}>
        <Menu opened withinPortal={false} onChange={noop}>
          <Menu.Target>
            <Button variant="default">Menu</Button>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Item>Rename</Menu.Item>
            <Menu.Item>Duplicate</Menu.Item>
            <Menu.Item color="red">Delete</Menu.Item>
          </Menu.Dropdown>
        </Menu>
        <Popover opened withinPortal={false} width={200}>
          <Popover.Target>
            <Button variant="default">Popover</Button>
          </Popover.Target>
          <Popover.Dropdown>
            <Text size="sm">A popover's words.</Text>
          </Popover.Dropdown>
        </Popover>
      </Group>

      <Title order={2}>Whole-area states</Title>
      <SimpleGrid cols={{ base: 1, sm: 2 }} spacing={12}>
        <Card>
          <EmptyState
            title="No invoices yet"
            body="Invoices appear here once one is sent."
            compact
          />
        </Card>
        <LoadError error={new ApiError(403, "Forbidden")} what="invoices" />
        <LoadError error={new ApiError(0, "Failed to fetch")} what="invoices" />
        <LoadError error={new ApiError(500, "Server error")} what="invoices" />
      </SimpleGrid>

      <Modal opened={modal} onClose={noop} title="A dialog">
        <Text size="sm">A dialog's body.</Text>
      </Modal>
      <BottomSheet opened={sheet} onClose={noop} title="A sheet">
        <Text size="sm">A sheet's body.</Text>
      </BottomSheet>
    </Stack>
  );
}
