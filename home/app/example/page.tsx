import SampleRun from "@/components/SampleRun";
import Link from "next/link";
export const metadata = {
  title: "Transaction analysis",
  description:
    "An interactive browser simulation of the Polymuse sample: a Python outlier check feeding a TypeScript risk score.",
  alternates: { canonical: "/example" }
};
export default function Example() {
  return (
    <>
      <div className="page-heading">
        <h1>Transaction analysis</h1>
        <p>
          Explore twelve payments from the desktop sample. This browser simulation reproduces the Python outlier check
          and TypeScript scoring formula.
        </p>
      </div>
      <SampleRun />
      <section id="start" className="result-steps">
        <h2>Read the result.</h2>
        <ol>
          <li>
            <strong>Detect outliers</strong>
            <p>
              Python compares each amount with the batch mean. At the default threshold of two standard deviations, the
              15,000 payment is the only flagged value.
            </p>
          </li>
          <li>
            <strong>Calculate the score</strong>
            <p>
              TypeScript divides the flagged count by the transaction count and multiplies by 100. One out of twelve
              gives 8.3.
            </p>
          </li>
          <li>
            <strong>Inspect the classification</strong>
            <p>
              Scores below 10 receive LOW. A score of 10 starts MODERATE, and 25 starts HIGH. This describes the share
              of unusual values in the batch.
            </p>
          </li>
        </ol>
      </section>
      <Link className="next-step" href="/guide#start">
        Run the sample on your desktop <span aria-hidden="true">→</span>
      </Link>
    </>
  );
}
