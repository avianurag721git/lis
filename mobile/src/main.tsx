import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter, HashRouter, Navigate, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthProvider } from "@lis/modules/auth/auth.context";
import { TenantProvider } from "@lis/modules/tenant/tenant.context";
import { isNativeApp } from "@lis/utils/nativeApp";
import { MobileGate, MobileLogin } from "./MobileApp";
import { absorbApiQueryParam, applyLiveUpdate, watchLiveUpdate } from "./liveUpdate";
import "./mobile.css";

absorbApiQueryParam();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false
    }
  }
});

const MobileRoutes = (): JSX.Element => (
  <Routes>
    <Route path="/login" element={<MobileLogin />} />
    <Route path="/*" element={<MobileGate />} />
    <Route path="*" element={<Navigate to="/" replace />} />
  </Routes>
);

const useHash = isNativeApp() || window.location.pathname.startsWith("/mobile-app");

void applyLiveUpdate();
watchLiveUpdate();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <TenantProvider>
          {useHash ? (
            <HashRouter>
              <MobileRoutes />
            </HashRouter>
          ) : (
            <BrowserRouter>
              <MobileRoutes />
            </BrowserRouter>
          )}
        </TenantProvider>
      </AuthProvider>
    </QueryClientProvider>
  </React.StrictMode>
);
