import type { LucideIcon } from "lucide-react";
import {
  Activity,
  BarChart3,
  Beaker,
  Building2,
  Calculator,
  ClipboardList,
  Cpu,
  CreditCard,
  FileText,
  FlaskConical,
  KeyRound,
  LayoutDashboard,
  ListChecks,
  Microscope,
  Package,
  Shield,
  Stethoscope,
  Truck,
  UserCog,
  Users,
  Wallet
} from "lucide-react";
import type { Permission } from "../../modules/auth/permissions";

export type SidebarBadgeKey = "pathologist" | "labReceiving" | "reagentsLow" | "resultEntry";

export type SidebarNavItem = {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
  badgeKey?: SidebarBadgeKey;
  superAdminOnly?: boolean;
  requiredPermission?: Permission | Permission[];
  matchPaths?: string[];
};

export type SidebarNavGroup = {
  id: string;
  title: string;
  defaultOpen?: boolean;
  items: SidebarNavItem[];
};

/** Dedicated Super Admin navigation focused on SaaS platform & subscriber management */
export const SUPER_ADMIN_NAV_GROUPS: SidebarNavGroup[] = [
  {
    id: "platform-control",
    title: "Platform Console",
    defaultOpen: true,
    items: [
      {
        to: "/superadmin",
        label: "Platform Command Center",
        icon: LayoutDashboard,
        end: true,
        matchPaths: ["/superadmin"]
      },
      {
        to: "/superadmin?tab=tenants",
        label: "Tenant 360° & Labs",
        icon: Building2
      },
      {
        to: "/superadmin?tab=subscriptions",
        label: "Subscriptions & MRR",
        icon: CreditCard
      },
      {
        to: "/superadmin?tab=users",
        label: "Global User Directory",
        icon: Users
      },
      {
        to: "/superadmin?tab=health",
        label: "System Health & Ops",
        icon: Activity
      },
      {
        to: "/audit-logs",
        label: "Global Audit Trail",
        icon: Shield
      },
      {
        to: "/operations",
        label: "Background Jobs & Ops",
        icon: Cpu
      }
    ]
  },
  {
    id: "lab-workspace",
    title: "Active Lab Workspace",
    defaultOpen: false,
    items: [
      {
        to: "/settings/catalog",
        label: "Master Test Catalog",
        icon: Package,
        matchPaths: ["/settings/catalog"]
      },
      {
        to: "/settings/test-studio",
        label: "Test Studio & Formulas",
        icon: Calculator,
        matchPaths: ["/settings/test-studio"]
      },
      {
        to: "/orders",
        label: "Orders & Patients",
        icon: ClipboardList,
        matchPaths: ["/patients", "/orders"]
      },
      {
        to: "/billing",
        label: "Cashier Desk & Billing",
        icon: Wallet,
        matchPaths: ["/billing", "/payments"]
      },
      {
        to: "/pathologist",
        label: "Pathologist Review",
        icon: Stethoscope,
        matchPaths: ["/pathologist", "/reports"]
      },
      {
        to: "/settings/tenant",
        label: "Tenant Report Designer",
        icon: Building2
      }
    ]
  }
];

export const SIDEBAR_NAV_GROUPS: SidebarNavGroup[] = [
  {
    id: "clinical",
    title: "Clinical Workflows",
    defaultOpen: true,
    items: [
      {
        to: "/orders",
        label: "Orders & Patients",
        icon: ClipboardList,
        requiredPermission: ["PATIENT_MANAGE", "ORDER_CREATE"],
        matchPaths: ["/patients", "/orders"]
      },
      {
        to: "/dispatch",
        label: "Home collection dispatch",
        icon: Truck,
        requiredPermission: "ORDER_CREATE"
      },
      {
        to: "/phlebotomy",
        label: "Phlebotomy & Logistics",
        icon: Truck,
        requiredPermission: "SAMPLE_COLLECT"
      },
      {
        to: "/lab-receiving",
        label: "Lab Receiving",
        icon: Beaker,
        badgeKey: "labReceiving",
        requiredPermission: "SAMPLE_RECEIVE"
      },
      {
        to: "/lab-results",
        label: "Result Entry Grid",
        icon: FlaskConical,
        badgeKey: "resultEntry",
        requiredPermission: "RESULT_ENTRY"
      },
      {
        to: "/pathologist",
        label: "Pathologist Approval",
        icon: Stethoscope,
        badgeKey: "pathologist",
        requiredPermission: "PATHOLOGIST_VERIFY"
      }
    ]
  },
  {
    id: "financials",
    title: "Financials & B2B",
    defaultOpen: true,
    items: [
      {
        to: "/billing",
        label: "Billing & invoices",
        icon: Wallet,
        requiredPermission: "BILLING_CREATE",
        matchPaths: ["/billing", "/payments"]
      },
      {
        to: "/b2b",
        label: "B2B Franchisees",
        icon: Building2,
        requiredPermission: "B2B_WALLET_MANAGE"
      },
      {
        to: "/analytics/referrals",
        label: "Referral Analytics",
        icon: BarChart3,
        requiredPermission: "ANALYTICS_VIEW"
      }
    ]
  },
  {
    id: "laboratory",
    title: "Laboratory & Instruments",
    defaultOpen: true,
    items: [
      {
        to: "/instruments",
        label: "Machine Interfacing",
        icon: Cpu,
        requiredPermission: "QC_MANAGE",
        matchPaths: ["/instruments"]
      },
      {
        to: "/inventory-qc?tab=inventory",
        label: "Reagent Inventory",
        icon: Microscope,
        badgeKey: "reagentsLow",
        requiredPermission: "REAGENT_MANAGE"
      },
      {
        to: "/inventory-qc?tab=qc",
        label: "Quality Control",
        icon: Activity,
        requiredPermission: "QC_MANAGE"
      }
    ]
  },
  {
    id: "saas",
    title: "SaaS & System",
    defaultOpen: true,
    items: [
      {
        to: "/",
        label: "Executive Dashboard",
        icon: LayoutDashboard,
        end: true,
        requiredPermission: "ANALYTICS_VIEW"
      },
      {
        to: "/setup",
        label: "Lab Setup Checklist",
        icon: ListChecks,
        requiredPermission: "SETTINGS_MANAGE",
        matchPaths: ["/setup"]
      },
      {
        to: "/settings/test-studio",
        label: "Test Studio & Formulas",
        icon: Calculator,
        requiredPermission: "SETTINGS_MANAGE",
        matchPaths: ["/settings/test-studio"]
      },
      {
        to: "/settings/catalog",
        label: "Test Catalog",
        icon: Package,
        requiredPermission: "SETTINGS_MANAGE",
        matchPaths: ["/settings/catalog"]
      },
      {
        to: "/settings/staff",
        label: "Staff & Roles",
        icon: UserCog,
        requiredPermission: "SETTINGS_MANAGE",
        matchPaths: ["/settings/staff"]
      },
      {
        to: "/settings/report-templates",
        label: "Report Templates",
        icon: FileText,
        requiredPermission: "SETTINGS_MANAGE",
        matchPaths: ["/settings/report-templates"]
      },
      {
        to: "/settings/permissions",
        label: "Role & Permission Settings",
        icon: KeyRound,
        requiredPermission: "SETTINGS_MANAGE"
      },
      {
        to: "/settings/tenant",
        label: "Tenant & Report Layout",
        icon: Building2,
        requiredPermission: "SETTINGS_MANAGE"
      },
      {
        to: "/operations",
        label: "Operations Console",
        icon: Activity,
        requiredPermission: "SETTINGS_MANAGE"
      },
      {
        to: "/audit-logs",
        label: "Audit Logs",
        icon: Shield,
        requiredPermission: "SETTINGS_MANAGE"
      },
      { to: "/saas-admin", label: "SaaS Admin", icon: Building2, superAdminOnly: true }
    ]
  }
];
