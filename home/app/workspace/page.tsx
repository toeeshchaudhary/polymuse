import ProductView from "@/components/ProductView";
import { SourceGuide } from "@/components/ProjectGuide";
import Link from "next/link";
export const metadata = {
  title: "Desktop workspace",
  description:
    "A tour of the Polymuse desktop IDE: the workflow canvas, code editor, Gateway manager and integrated terminal.",
  alternates: { canonical: "/workspace" }
};
export default function Workspace() {
  return (
    <>
      <div className="page-heading">
        <h1>Inside the workspace</h1>
        <p>Follow a workflow from source code to its execution trace. Choose an area to explore the desktop app.</p>
      </div>
      <ProductView />
      <SourceGuide />
      <Link className="next-step" href="/example">
        Explore the transaction workflow <span aria-hidden="true">→</span>
      </Link>
    </>
  );
}
