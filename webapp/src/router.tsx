import {
  createHashHistory,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  lazyRouteComponent,
  notFound,
  Outlet,
  redirect,
  type ToOptions,
} from "@tanstack/react-router";
import { lazy, Suspense } from "react";
import type { Permission } from "@/auth/rbac";
import { registrationOpen } from "@/auth/registration";
import { assertMayOpen, moduleNotFound } from "@/auth/routeGuards";
import { AppLayout } from "@/components/AppLayout";
import { RoutePending } from "@/components/page/RoutePending";
import { ShellPending } from "@/components/page/ShellPending";
import { loadResources, loadShellSetup } from "@/crud/loadResources";
import { permissionFor, type ResourceAction } from "@/crud/permissions";
import { getResource } from "@/crud/registry";
import { AppHomePage } from "@/features/home/AppHomePage";
import { HomeRoute } from "@/features/home/HomeRoute";
import { NotFoundPage } from "@/features/not-found/NotFoundPage";
import { routerHistoryMode } from "@/lib/routerHistory";
import { findApp, findItem, landingItem } from "@/menu";
import { paths } from "@/paths";
import { ensureTeamKept } from "@/people/availability";
import { acceptingPeopleAdapter, getPeople, peopleAdapter } from "@/people/config";
import type { MembersTab } from "@/people/MembersPage";
import { focusRedirect } from "@/shell/focus";

/**
 * Router context. Populated from main.tsx with auth helpers, so guards
 * (beforeLoad) can check login status & permissions BEFORE the route component renders.
 */
export interface RouterContext {
  auth: {
    isAuthenticated: () => boolean;
    /** Whether the stored session is still being restored (a reload). Left out: never. */
    restoring?: () => boolean;
    can: (p: Permission) => boolean;
    /** Whether the store runs a module; true when the session names none. Left out: nothing
     *  is filtered by module. */
    runs?: (module?: string) => boolean;
    /** The one screen the signed-in person is held to (`setFocusedRoles`), or null for the whole shell. Left out:
     *  nobody is. */
    focus?: () => string | null;
    /** The account screen a person held to one screen may open too, or null. */
    focusAccount?: () => string | null;
  };
}

// The engine's list, create, record and report screens are chunks of their own too: the table, the form inputs and the
// drag-and-drop they carry are fetched when the first of those screens opens (or on hover, `defaultPreload`), so the
// first load is the shell and the start page.
const ResourceListPage = lazyRouteComponent(
  () => import("@/crud/pages/ResourceListPage"),
  "ResourceListPage",
);
const RecordCreatePage = lazyRouteComponent(
  () => import("@/crud/pages/RecordCreatePage"),
  "RecordCreatePage",
);
const RecordDetailPage = lazyRouteComponent(
  () => import("@/crud/pages/RecordDetailPage"),
  "RecordDetailPage",
);
const ResourceReportPage = lazyRouteComponent(
  () => import("@/crud/pages/ResourceReportPage"),
  "ResourceReportPage",
);

// The team screens are a chunk of their own, fetched when `/people` opens: the member list, the invite dialog and the
// sheet are not part of the start page.
const MembersPage = lazy(() =>
  import("@/people/MembersPage").then((m) => ({ default: m.MembersPage })),
);

// The install page is a chunk of its own, fetched when `/install-app` opens.
const InstallAppPage = lazyRouteComponent(
  () => import("@/features/install/InstallAppPage"),
  "InstallAppPage",
);

// The sign-in pages are chunks of their own, fetched when their address opens: a person who is already signed in
// never downloads them, and the first load carries the shell and the start page only.
const LoginPage = lazyRouteComponent(() => import("@/features/auth/LoginPage"), "LoginPage");
const ForgotPasswordPage = lazyRouteComponent(
  () => import("@/features/auth/ForgotPasswordPage"),
  "ForgotPasswordPage",
);
const ResetPasswordPage = lazyRouteComponent(
  () => import("@/features/auth/ResetPasswordPage"),
  "ResetPasswordPage",
);
const RegisterPage = lazyRouteComponent(
  () => import("@/features/auth/RegisterPage"),
  "RegisterPage",
);
const VerifyEmailPage = lazyRouteComponent(
  () => import("@/features/auth/VerifyEmailPage"),
  "VerifyEmailPage",
);
const AcceptInvitePage = lazyRouteComponent(
  () => import("@/features/auth/AcceptInvitePage"),
  "AcceptInvitePage",
);

const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: () => <Outlet />,
});

// --- Public route: login ---
const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/login",
  component: LoginPage,
  // Preserve the deep link the protected guard captured (`?redirect=/provider`).
  validateSearch: (search: Record<string, unknown>): { redirect?: string } => ({
    redirect: typeof search.redirect === "string" ? search.redirect : undefined,
  }),
  beforeLoad: ({ context, search }) => {
    if (context.auth.isAuthenticated()) {
      throw redirect({ to: (search.redirect ?? "/") as ToOptions["to"] });
    }
  },
});

// --- Public route: forgot password ---
const forgotPasswordRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/forgot-password",
  component: ForgotPasswordPage,
  beforeLoad: ({ context }) => {
    if (context.auth.isAuthenticated()) throw redirect({ to: "/" });
  },
});

// --- Public route: a new password from a reset link (`?token=…&email=…`), or from a mailed code (`?email=…`;
// `sent=1` when the forgot page has just asked for one) ---
const resetPasswordRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/reset-password",
  component: ResetPasswordPage,
  validateSearch: (
    search: Record<string, unknown>,
  ): { token?: string; email?: string; sent?: 1 } => ({
    // A code of digits only arrives parsed as a number.
    token:
      typeof search.token === "string"
        ? search.token
        : typeof search.token === "number"
          ? String(search.token)
          : undefined,
    email: typeof search.email === "string" ? search.email : undefined,
    sent: search.sent === 1 || search.sent === "1" ? 1 : undefined,
  }),
});

// --- Public route: register ---
const registerRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/register",
  component: RegisterPage,
  beforeLoad: ({ context }) => {
    if (context.auth.isAuthenticated()) throw redirect({ to: "/" });
    // A product whose accounts are made elsewhere closes the page (`setRegistration`).
    if (!registrationOpen()) throw redirect({ to: "/login" });
  },
});

// --- Public route: email verification (OTP after register) ---
const verifyEmailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/verify-email",
  component: VerifyEmailPage,
  // Carries the email forwarded from registration (`?email=`).
  validateSearch: (search: Record<string, unknown>): { email?: string } => ({
    email: typeof search.email === "string" ? search.email : undefined,
  }),
  beforeLoad: ({ context }) => {
    if (context.auth.isAuthenticated()) throw redirect({ to: "/" });
  },
});

// --- Public route: accept a team invitation. Reachable signed in or out: the token is the credential, and a
// signed-in person may be the invited one. The page reads the token once and drops it from the address. ---
const acceptInviteRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: paths.acceptInvite,
  component: AcceptInvitePage,
  validateSearch: (search: Record<string, unknown>): { token?: string } => ({
    token: typeof search.token === "string" ? search.token : undefined,
  }),
  beforeLoad: async () => {
    // The page names the roles the product's shell setup registers; a failed fetch leaves it naming them by key.
    await loadShellSetup().catch(() => undefined);
    // A build whose backend keeps no team, or whose team API accepts invitations another way, has no page here.
    if (!acceptingPeopleAdapter()) throw notFound();
  },
});

// --- Protected shell: all admin routes are children of this ---
const protectedRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "protected",
  component: AppLayout,
  // The shell waits for the registry (below) with the loader the restore showed, so signing in is one calm wait.
  pendingComponent: ShellPending,
  pendingMs: 0,
  beforeLoad: async ({ context, location }) => {
    // A session still being restored is not "no session": the guard runs again once the restore answers, and only
    // a restore that found none goes to sign-in.
    if (context.auth.restoring?.()) return;
    if (!context.auth.isAuthenticated()) {
      throw redirect({ to: "/login", search: { redirect: location.href } });
    }
    // A role held to one screen lands on it from any address, the start page and a deep link included.
    const focus = context.auth.focus?.();
    const held = focus
      ? focusRedirect({ path: focus }, location.pathname, context.auth.focusAccount?.())
      : null;
    if (held) throw redirect({ to: held as ToOptions["to"], replace: true });
    // Every screen under the shell reads descriptors: the registry is in before the first of them is matched.
    await loadResources();
  },
});

/** The team screen: members and invitations, `?tab=`, and `?invite=1` to open the invite dialog. Offered where the
 *  backend keeps a team, to a caller who may read it; where it keeps none, the address goes home. */
const membersRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: paths.members,
  component: MembersRoute,
  validateSearch: (search: Record<string, unknown>): { tab?: MembersTab; invite?: 1 } => ({
    tab: search.tab === "invitations" ? "invitations" : undefined,
    invite: search.invite === 1 || search.invite === "1" || search.invite === true ? 1 : undefined,
  }),
  beforeLoad: async ({ context, location }) => {
    const adapter = peopleAdapter();
    if (!adapter) throw notFound();
    guardAction(context, adapter.permissions.viewMembers);
    const { membersRedirectTo } = getPeople();
    if (membersRedirectTo && membersRedirectTo !== paths.members) {
      throw redirect({
        href: `${membersRedirectTo}${location.searchStr}${location.hash ? `#${location.hash}` : ""}`,
        replace: true,
      });
    }
    // A backend that keeps no team has nothing here: a bookmark or a deep link goes home, as the menu hides it.
    if (!(await ensureTeamKept())) throw redirect({ to: "/", replace: true });
  },
});

function MembersRoute() {
  const search = membersRoute.useSearch();
  const navigate = membersRoute.useNavigate();
  return (
    <Suspense fallback={<RoutePending />}>
      <MembersPage
        tab={search.tab ?? "members"}
        invite={search.invite === 1}
        onTabChange={(tab) =>
          navigate({
            search: (prev) => ({ ...prev, tab: tab === "invitations" ? "invitations" : undefined }),
            replace: true,
          })
        }
        onInviteChange={(open) =>
          navigate({ search: (prev) => ({ ...prev, invite: open ? 1 : undefined }), replace: true })
        }
      />
    </Suspense>
  );
}

/** How to install the app on the device. Open to any signed-in person; a menu offers it where a product wants it. */
const installAppRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: paths.installApp,
  component: InstallAppPage,
});

const indexRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: "/",
  component: HomeRoute,
});

/** Guard a resource route by the permission of the action it opens (UX-only; the backend is the real
 *  authority). A caller without it lands on the not-found screen. Resources without a permission are open. */
function guardAction(context: RouterContext, perm?: Permission) {
  assertMayOpen(context, perm);
}

/** A path names an app the menu declares, or it is a 404 (inside the shell). */
function requireApp(appId: string) {
  if (!findApp(appId)) throw notFound();
}

/** …and a resource that app lists and the registry knows, readable by the caller. */
function requireResource(
  context: RouterContext,
  appId: string,
  resourceId: string,
  action: ResourceAction = "read",
) {
  requireApp(appId);
  const d = getResource(resourceId);
  if (!d || !findItem(appId, resourceId)) throw notFound();
  // A module the store does not run has no screens here; the not-found screen says the module is not switched on.
  if (d.module && context.auth.runs && !context.auth.runs(d.module)) throw moduleNotFound(d.module);
  // Reading the list needs read; the create screen needs create on top of it, and a resource that takes no create
  // has no create screen at all.
  if (action === "create" && d.creates === false) throw notFound();
  guardAction(context, permissionFor(d, "read"));
  if (action !== "read") guardAction(context, permissionFor(d, action));
}

// --- Generic CRUD routes: /<app>[/<resource>[/new | /<record>]] ---
// The first two segments are params, so a path that names no app or no resource is rejected in
// `beforeLoad` and renders the not-found page inside the shell. `new` is static and outranks
// the `$recordId` param.
const appRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: "/$appId",
  component: AppHomePage,
  beforeLoad: ({ context, params }) => {
    requireApp(params.appId);
    // An app of a few screens opens on its first one (`landing: "first-item"`), in place of the overview.
    const first = landingItem(params.appId, context.auth.can, context.auth.runs);
    if (first)
      throw redirect({ to: paths.item(params.appId, first) as ToOptions["to"], replace: true });
  },
});

const listRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: "/$appId/$resourceId",
  component: ResourceListPage,
  beforeLoad: ({ context, params }) => requireResource(context, params.appId, params.resourceId),
});

const createRecordRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: "/$appId/$resourceId/new",
  component: RecordCreatePage,
  beforeLoad: ({ context, params }) =>
    requireResource(context, params.appId, params.resourceId, "create"),
});

// A collection's report, offered by a resource that reads one (`report`).
const reportRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: "/$appId/$resourceId/report",
  component: ResourceReportPage,
  beforeLoad: ({ context, params }) => {
    requireResource(context, params.appId, params.resourceId);
    if (!getResource(params.resourceId)?.report) throw notFound();
  },
});

const recordRoute = createRoute({
  getParentRoute: () => protectedRoute,
  path: "/$appId/$resourceId/$recordId",
  component: RecordDetailPage,
  beforeLoad: ({ context, params }) => requireResource(context, params.appId, params.resourceId),
});

const routeTree = rootRoute.addChildren([
  loginRoute,
  forgotPasswordRoute,
  resetPasswordRoute,
  registerRoute,
  verifyEmailRoute,
  acceptInviteRoute,
  protectedRoute.addChildren([
    indexRoute,
    membersRoute,
    installAppRoute,
    appRoute,
    listRoute,
    createRecordRoute,
    reportRoute,
    recordRoute,
  ]),
]);

/**
 * The router's base path for a Vite `base`: `/` at the root, `/admin` for `/admin/`. A host that
 * serves this build under a sub-path (`vite build --base=/admin/`) needs it, or none of the
 * app's own URLs would match. A relative base (`./`) cannot name a router prefix, so it is the root.
 */
export function routerBasepath(baseUrl: string): string {
  if (!baseUrl.startsWith("/")) return "/";
  const trimmed = baseUrl.replace(/\/+$/, "");
  return trimmed === "" ? "/" : trimmed;
}

export function buildRouter(
  context: RouterContext,
  basepath = routerBasepath(import.meta.env.BASE_URL),
) {
  return createRouter({
    routeTree,
    context,
    basepath,
    // A product on a host with no fallback to index.html writes its addresses after a `#` (`setRouterHistory`).
    ...(routerHistoryMode() === "hash" ? { history: createHashHistory() } : {}),
    defaultPreload: "intent",
    // A screen still being fetched (its chunk, its guard) shows the shape of a page after a short wait, so the shell
    // never frames an empty space; a fetch quicker than the wait shows no flash.
    defaultPendingComponent: RoutePending,
    defaultPendingMs: 150,
    defaultPendingMinMs: 0,
    defaultNotFoundComponent: NotFoundPage,
  });
}

// Global type-safety for TanStack Router.
declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof buildRouter>;
  }
}
