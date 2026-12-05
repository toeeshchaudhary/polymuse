import Link from "next/link";
import { routes } from "@/lib/site";

export const metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <section className="page-heading not-found">
      <h1>This node isn&apos;t on the canvas.</h1>
      <p>Error 404: the page you followed doesn&apos;t exist or has moved. Pick up from one of these instead.</p>
      <div className="reading-list">
        <Link href="/">
          <strong>
            Home <span aria-hidden="true">→</span>
          </strong>
        </Link>
        {routes.map(({ href, label }) => (
          <Link key={href} href={href}>
            <strong>
              {label} <span aria-hidden="true">→</span>
            </strong>
          </Link>
        ))}
      </div>
    </section>
  );
}
