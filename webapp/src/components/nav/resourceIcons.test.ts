import { IconBolt, IconMessageCircle, IconUser, IconUsers } from "@tabler/icons-react";
import { describe, expect, it } from "vitest";
import { iconForResource } from "./resourceIcons";

describe("a resource's icon by its name", () => {
  it("tells a conversation, a saved reply and a group of customers apart from a customer", () => {
    expect(iconForResource("conversation")).toBe(IconMessageCircle);
    expect(iconForResource("canned-reply")).toBe(IconBolt);
    expect(iconForResource("customer-group")).toBe(IconUsers);
    expect(iconForResource("customer")).toBe(IconUser);
  });
});
