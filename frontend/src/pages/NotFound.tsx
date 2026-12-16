import { Link } from "react-router-dom";
import { PageHeader } from "@/components/common";

export default function NotFound() {
  return (
    <>
      <PageHeader title="Page not found" description="This address does not match any page." />
      <Link to="/" className="text-sm font-medium text-accent hover:underline">Go to the Executive Overview</Link>
    </>
  );
}
