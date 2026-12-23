import { useQuery } from "@tanstack/react-query";
import { Navigate } from "react-router-dom";
import { useAuth } from "../modules/auth/auth.context";
import { resolveHomePath } from "../modules/auth/homePath";
import { normalizeRole } from "../modules/auth/permissions";
import { onboardingApi, ONBOARDING_QUERY_KEY } from "../modules/tenant/onboarding.service";
import { DashboardPage } from "./DashboardPage";

/** `/` is the executive dashboard only when the role can see it; otherwise send them to their work queue. */
export const HomeLandingPage = (): JSX.Element | null => {
  const { user, isAuthenticated, hasPermission } = useAuth();
  const isLabAdmin = Boolean(
    user && normalizeRole(user.role) !== "SUPER_ADMIN" && hasPermission("SETTINGS_MANAGE")
  );
  const onboarding = useQuery({
    queryKey: ONBOARDING_QUERY_KEY,
    queryFn: onboardingApi.status,
    enabled: isLabAdmin
  });

  if (isAuthenticated && !user) {
    return null;
  }
  // Lab administrators land on first-time setup until the lab is marked ready.
  if (isLabAdmin) {
    if (onboarding.isLoading) return null;
    if (onboarding.data && !onboarding.data.completedAt) {
      return <Navigate to="/setup" replace />;
    }
  }

  const home = resolveHomePath(user);

  if (home === "/saas-admin") {
    return <Navigate to="/saas-admin" replace />;
  }

  if (home === "/") {
    return <DashboardPage />;
  }

  return <Navigate to={home} replace />;
};
