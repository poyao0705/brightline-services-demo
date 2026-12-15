import { getCommissionService } from "@/app/api/_lib/service";
import { CommissionDashboard } from "@/components/CommissionDashboard";

export const dynamic = "force-dynamic";

export default function HomePage() {
  const initialView = getCommissionService().getCurrentRunView();
  return <CommissionDashboard initialView={initialView} />;
}
