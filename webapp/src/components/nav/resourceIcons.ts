import {
  IconActivity,
  IconAddressBook,
  IconArticle,
  IconBell,
  IconBolt,
  IconBook,
  IconBoxSeam,
  IconBuildingBank,
  IconBuildingSkyscraper,
  IconBuildingStore,
  IconBuildingWarehouse,
  IconCalendarStats,
  IconChartBar,
  IconClock,
  IconCoin,
  IconContract,
  IconCreditCard,
  IconDeviceMobile,
  IconDiscount,
  IconFileExport,
  IconFileInvoice,
  IconFiles,
  IconFileText,
  IconFingerprint,
  IconGift,
  IconHeadset,
  IconHeartHandshake,
  IconHistory,
  IconKey,
  IconMapPin,
  IconMessageCircle,
  IconPackage,
  IconPackageImport,
  IconPackages,
  IconPassword,
  IconPhoto,
  IconReceipt,
  IconReceiptRefund,
  IconRefresh,
  IconScale,
  IconSettings,
  IconShoppingBag,
  IconShoppingCart,
  IconSitemap,
  IconStack2,
  IconStar,
  IconTools,
  IconTransfer,
  IconTruck,
  IconTruckDelivery,
  IconUpload,
  IconUser,
  IconUserCog,
  IconUsers,
} from "@tabler/icons-react";
import type { ComponentType } from "react";

type IconType = ComponentType<{ size?: number | string }>;

/**
 * Resource → icon by meaning. Resources are auto-generated and rarely carry a
 * hand-set icon, so we derive one from the kebab-case name. Rules are ordered
 * specific → generic: the first keyword found in the name wins, so place
 * narrow terms (`transaction`, `loyalty`) before broad ones (`customer`).
 */
const RULES: [string, IconType][] = [
  // Orders & fulfillment
  ["transaction", IconReceipt],
  ["delivery", IconTruckDelivery],
  ["pickup", IconPackageImport],
  ["goods-receipt", IconTruck],
  ["purchase", IconShoppingBag],
  ["quotation", IconFileText],
  ["refund", IconReceiptRefund],
  ["order", IconShoppingCart],
  // Customers & people
  ["conversation", IconMessageCircle],
  ["chat", IconMessageCircle],
  ["canned", IconBolt],
  ["customer-group", IconUsers],
  ["address", IconMapPin],
  ["loyalty", IconGift],
  ["preference", IconSettings],
  ["review", IconStar],
  ["rating", IconStar],
  ["profile", IconAddressBook],
  ["staff", IconUsers],
  // Catalog
  ["bundle", IconPackages],
  ["subscription", IconRefresh],
  ["product", IconPackage],
  // Inventory
  ["warehouse", IconBuildingWarehouse],
  ["consignment", IconTransfer],
  ["stock", IconStack2],
  ["inventory", IconBoxSeam],
  // Finance
  ["invoice", IconFileInvoice],
  ["payment", IconCreditCard],
  ["reconciliation", IconScale],
  ["settlement", IconScale],
  ["fiscal", IconCalendarStats],
  ["financial", IconCalendarStats],
  ["ledger", IconBook],
  ["journal", IconBook],
  ["accounting", IconBook],
  ["bank", IconBuildingBank],
  ["account", IconBuildingBank],
  ["earning", IconCoin],
  ["cost", IconCoin],
  // Providers, outlets, services
  ["outlet", IconBuildingStore],
  ["equipment", IconTools],
  ["service", IconTools],
  ["zone", IconMapPin],
  ["coverage", IconMapPin],
  ["provider", IconBuildingStore],
  // Marketing & content
  ["promo", IconDiscount],
  ["campaign", IconDiscount],
  ["advertisement", IconDiscount],
  ["banner", IconPhoto],
  ["blog", IconArticle],
  ["page", IconArticle],
  // Location
  ["country", IconMapPin],
  ["province", IconMapPin],
  ["city", IconMapPin],
  ["district", IconMapPin],
  // Corporate & partners
  ["contract", IconContract],
  ["corporate", IconBuildingSkyscraper],
  ["partner", IconHeartHandshake],
  ["agent", IconHeadset],
  // Platform
  ["notification", IconBell],
  ["analytics", IconChartBar],
  ["performance", IconChartBar],
  ["workflow", IconSitemap],
  // Files
  ["export", IconFileExport],
  ["upload", IconUpload],
  ["thumbnail", IconPhoto],
  ["file", IconFiles],
  // Access & security
  ["role", IconUserCog],
  ["permission", IconKey],
  ["password", IconPassword],
  ["mfa", IconDeviceMobile],
  ["device", IconDeviceMobile],
  ["session", IconClock],
  ["oauth", IconFingerprint],
  ["saml", IconFingerprint],
  ["ldap", IconFingerprint],
  ["token", IconKey],
  ["audit", IconHistory],
  ["log", IconHistory],
  ["event", IconActivity],
  // Generic people (kept last so specific customer-* names match above first)
  ["customer", IconUser],
  ["user", IconUser],
];

/** Best-effort icon for a resource by its (kebab-case) name. */
export function iconForResource(name: string): IconType {
  for (const [keyword, icon] of RULES) {
    if (name.includes(keyword)) return icon;
  }
  return IconFileText;
}
