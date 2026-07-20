import { Panel } from "./shared";
export function PrivacyPage() {
  return (
    <Panel title="Privacy Policy" subtitle="Effective July 20, 2026">
      <div className="prose prose-invert max-w-none text-sm text-muted-foreground">
        <p>
          Spark Squad stores account identity, profile details, saved
          simulations, collaboration content, support requests, and security
          logs needed to operate and protect the service.
        </p>
        <p>
          Password accounts may use the simulator without external email
          verification. They are not added to exact-email discovery until an
          email-delivery verification integration is available. Google accounts
          use the verified email supplied by Google.
        </p>
        <p>
          Private records are owner-scoped. Exact verified email lookup is used
          for discovery; there is no public directory. Sharing happens only when
          you explicitly choose a recipient.
        </p>
        <p>
          Session network information may include IP address and approximate
          location provided by the hosting network. It is used for security
          diagnostics, not precise tracking.
        </p>
        <p>
          Deleting an account permanently removes its owned data through
          database cascades, except minimal aggregate statistics and audit
          records where retention is required for service security.
        </p>
      </div>
    </Panel>
  );
}
export function TermsPage() {
  return (
    <Panel title="Terms of Service" subtitle="Effective July 20, 2026">
      <div className="prose prose-invert max-w-none text-sm text-muted-foreground">
        <p>
          Use the simulator lawfully and verify engineering outputs before
          relying on them in real deployments. Simulation results are estimates,
          not guarantees of radio performance.
        </p>
        <p>
          Do not abuse accounts, messaging, automation limits, or access
          controls. Administrators may block abusive accounts and preserve an
          audit trail of privileged actions.
        </p>
        <p>
          All authenticated accounts can use the complete simulator feature set.
          The permanent owner identity is protected from reassignment through
          ordinary administration.
        </p>
      </div>
    </Panel>
  );
}
