import Link from "next/link";
import { latestRelease } from "@/lib/release";
import { site } from "@/lib/site";
import styles from "./SiteFooter.module.css";

export async function SiteFooter() {
  const { version } = await latestRelease();
  return (
    <footer className={styles.footer} id="footer">
      <div className={styles.inner}>
        <div className={styles.main}>
          <div>
            <Link href="/" className={styles.wordmark} aria-label="Polymuse home">
              <svg viewBox="0 0 92 60" fill="none" aria-hidden="true">
                {[24, 16, 8, 0].map((x, index) => (
                  <path
                    key={x}
                    className={styles.layer}
                    style={{ "--offset": x, "--open": x * 1.45 } as React.CSSProperties}
                    d="M28 4 54 30 28 56 2 30Z"
                    fill="#141516"
                    stroke={["#384047", "#51616e", "#7892a7", "#dce3e8"][index]}
                    strokeWidth="2"
                  />
                ))}
                <path d="m28 21 9 9-9 9-9-9Z" fill="#79bbef" />
              </svg>
              Polymuse
            </Link>
            <p className={styles.tagline}>{site.tagline}</p>
          </div>
          <nav aria-label="Explore Polymuse" className={styles.links}>
            <strong>Explore</strong>
            <Link href="/workspace">Desktop workspace</Link>
            <Link href="/example">Transaction example</Link>
          </nav>
          <nav aria-label="Footer resources" className={styles.links}>
            <strong>Resources</strong>
            <Link href="/guide">User guide</Link>
            <Link href="/docs">Documentation</Link>
            <Link href="/docs/creating-nodes">Creating nodes</Link>
            <Link href="/guide#languages">Runtime requirements</Link>
          </nav>
        </div>
        <div className={styles.strip}>
          <a href={site.downloadHref}>
            Download for Windows <span aria-hidden="true">↓</span>
          </a>
          <small>
            {site.platform} · v{version}
          </small>
          <a href="#top" className={styles.top}>
            Back to top <span aria-hidden="true">↑</span>
          </a>
        </div>
      </div>
    </footer>
  );
}
