import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { CheckCircle2, Circle, ClipboardCheck, Loader2, Rocket } from "lucide-react";
import {
  onboardingApi,
  OnboardingStatus,
  OnboardingStepId,
  ONBOARDING_QUERY_KEY
} from "../modules/tenant/onboarding.service";
import { useTenant } from "../modules/tenant/tenant.context";
import { formatDateTime } from "../utils/dateFormat";

const STEP_META: Record<OnboardingStepId, { title: string; to: string; action: string }> = {
  organization: { title: "Organization details", to: "/settings/tenant", action: "Open lab settings" },
  location: { title: "Primary location", to: "/settings/tenant", action: "Set address and state" },
  branding: { title: "Branding", to: "/settings/tenant", action: "Upload logo and colours" },
  departments: { title: "Departments", to: "/settings/catalog", action: "Add departments" },
  catalog: { title: "Test catalog", to: "/settings/catalog", action: "Set up tests" },
  pricing: { title: "Test pricing", to: "/settings/catalog", action: "Set prices" },
  reportTemplates: { title: "Report templates", to: "/settings/report-templates", action: "Design a report" },
  staff: { title: "Staff accounts", to: "/settings/staff", action: "Add staff" },
  roles: { title: "Roles and approvers", to: "/settings/staff", action: "Assign roles" },
  billing: { title: "Billing and tax", to: "/settings/tenant", action: "Review billing settings" },
  notifications: { title: "Report delivery", to: "/settings/tenant", action: "Review delivery settings" },
  review: { title: "Review and go live", to: "/setup", action: "" }
};

const errorMessage = (err: unknown): string =>
  (err as { response?: { data?: { message?: string } } })?.response?.data?.message ??
  (err as Error)?.message ??
  "Request failed";

export const SetupPage = (): JSX.Element => {
  const qc = useQueryClient();
  const { branding, config } = useTenant();
  const labName = config?.brandingName || "your laboratory";

  const { data, isLoading, error } = useQuery({
    queryKey: ONBOARDING_QUERY_KEY,
    queryFn: onboardingApi.status,
    refetchOnWindowFocus: true
  });

  const onSuccess = (next: OnboardingStatus): void => {
    qc.setQueryData(ONBOARDING_QUERY_KEY, next);
  };
  const acknowledge = useMutation({ mutationFn: onboardingApi.acknowledge, onSuccess });
  const complete = useMutation({ mutationFn: onboardingApi.complete, onSuccess });

  if (isLoading) {
    return (
      <section className="page-shell" aria-busy="true">
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="spin h-4 w-4" aria-hidden /> Loading setup progress…
        </p>
      </section>
    );
  }
  if (error || !data) {
    return (
      <section className="page-shell">
        <p className="status-error" role="alert">
          Could not load setup progress: {errorMessage(error)}
        </p>
      </section>
    );
  }

  const requiredLeft = data.requiredRemaining.map((id) => STEP_META[id].title);

  return (
    <section className="page-shell space-y-6" style={{ ["--primary-color" as string]: branding.primaryColor }}>
      <div className="page-head">
        <h1 className="page-title flex items-center gap-2.5">
          <ClipboardCheck className="h-6 w-6 text-primary" aria-hidden />
          Set up {labName}
        </h1>
        <p className="page-subtitle mt-1">
          Work through these steps in any order. Progress is saved as you configure each area, so you can leave and
          come back at any time.
        </p>
      </div>

      <div className="rounded-xl border border-border bg-card p-5 shadow-sm">
        <div className="flex items-center justify-between text-sm font-medium">
          <span id="setup-progress-label">Setup progress</span>
          <span data-testid="setup-progress-percent">{data.progressPercent}%</span>
        </div>
        <div
          className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-muted"
          role="progressbar"
          aria-labelledby="setup-progress-label"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={data.progressPercent}
        >
          <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${data.progressPercent}%` }} />
        </div>
        {data.completedAt ? (
          <p className="mt-3 text-sm text-medical-emerald" role="status">
            Your laboratory was marked ready on {formatDateTime(data.completedAt)}.
          </p>
        ) : null}
      </div>

      <ol className="grid gap-3 md:grid-cols-2" aria-label="Setup steps">
        {data.steps.map((step, idx) => {
          const meta = STEP_META[step.id];
          return (
            <li
              key={step.id}
              data-testid={`setup-step-${step.id}`}
              data-done={step.done ? "true" : "false"}
              className={`rounded-xl border p-4 shadow-sm ${step.done ? "border-medical-emerald/40 bg-medical-emerald/5" : "border-border bg-card"}`}
            >
              <div className="flex items-start gap-3">
                {step.done ? (
                  <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-medical-emerald" aria-hidden />
                ) : (
                  <Circle className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
                )}
                <div className="min-w-0 flex-1 space-y-1">
                  <h2 className="text-sm font-semibold">
                    {idx + 1}. {meta.title}
                    {step.required ? <span className="ml-2 text-[11px] font-medium text-muted-foreground">Required</span> : null}
                    <span className="sr-only">{step.done ? " (done)" : " (not done)"}</span>
                  </h2>
                  <p className="text-xs text-muted-foreground">{step.detail}</p>
                  <div className="flex flex-wrap gap-2 pt-1">
                    {step.id !== "review" ? (
                      <Link to={meta.to} className="text-xs font-medium text-primary underline-offset-2 hover:underline">
                        {meta.action}
                      </Link>
                    ) : null}
                    {step.acknowledgeable && !step.done ? (
                      <button
                        type="button"
                        className="text-xs font-medium text-primary underline-offset-2 hover:underline disabled:opacity-50"
                        disabled={acknowledge.isPending}
                        onClick={() => acknowledge.mutate(step.id)}
                      >
                        Mark as reviewed
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
            </li>
          );
        })}
      </ol>

      {!data.completedAt ? (
        <div className="rounded-xl border border-border bg-card p-5 shadow-sm space-y-3">
          <h2 className="text-base font-semibold">Go live</h2>
          {requiredLeft.length > 0 ? (
            <p className="text-sm text-muted-foreground">Still required before go-live: {requiredLeft.join(", ")}.</p>
          ) : (
            <p className="text-sm text-muted-foreground">All required steps are complete.</p>
          )}
          {complete.error ? (
            <p className="status-error" role="alert">
              {errorMessage(complete.error)}
            </p>
          ) : null}
          {acknowledge.error ? (
            <p className="status-error" role="alert">
              {errorMessage(acknowledge.error)}
            </p>
          ) : null}
          <button
            type="button"
            className="btn btn-primary inline-flex items-center gap-2"
            disabled={requiredLeft.length > 0 || complete.isPending}
            onClick={() => complete.mutate()}
          >
            <Rocket className="h-4 w-4" aria-hidden /> Mark laboratory ready
          </button>
        </div>
      ) : null}
    </section>
  );
};
