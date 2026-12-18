import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@medusajs/ui";
import "@medusajs/dashboard/css";
import FilamentBulkPage from "../../../src/admin/routes/filament-bulk/page";

createRoot(document.getElementById("root")).render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <FilamentBulkPage />
    <Toaster />
  </QueryClientProvider>,
);
