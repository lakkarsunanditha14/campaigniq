import { Link } from "react-router-dom";
import { EmptyState } from "@/components/feedback";
import { PageHeader } from "@/components/page";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <>
      <PageHeader title="Page not found" description="The address does not match any page of CampaignIQ." />
      <EmptyState title="Nothing here" className="py-16"
        action={<Button asChild variant="primary"><Link to="/">Go to the overview</Link></Button>}>
        Check the address, or use search (Ctrl K) to find a campaign or decision request.
      </EmptyState>
    </>
  );
}
