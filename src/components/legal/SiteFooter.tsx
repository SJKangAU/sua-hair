// SiteFooter.tsx
// Shared site footer for the public, customer-facing surfaces (booking page
// and the legal pages). Carries the salon contact line plus links to the
// Privacy Policy and Terms of Service so those pages are reachable from
// anywhere a customer lands. Uses react-router <Link> for the in-app legal
// routes and a plain external anchor for the marketing site.

import { Link } from "react-router-dom";
import { todayString } from "../../lib/dates";

const linkStyle: React.CSSProperties = {
  color: "var(--ink-muted)",
  textDecoration: "none",
  transition: "color var(--transition-fast)",
};

const SiteFooter = () => {
  return (
    <footer
      style={{
        borderTop: "1px solid var(--border)",
        padding: "2rem",
        textAlign: "center",
        color: "var(--grey-muted)",
        fontSize: "var(--text-xs)",
        letterSpacing: "0.02em",
      }}
    >
      <p>Sua Hair Studio © {todayString().slice(0, 4)} · (03) 9569 0840 · 325 Stephensons Rd, Mount Waverley VIC 3149</p>
      <p
        style={{
          marginTop: "0.5rem",
          display: "flex",
          gap: "0.5rem 1.5rem",
          justifyContent: "center",
          alignItems: "center",
          flexWrap: "wrap",
        }}
      >
        <Link to="/privacy" style={linkStyle}>
          Privacy Policy
        </Link>
        <Link to="/terms" style={linkStyle}>
          Terms of Service
        </Link>
        <a
          href="https://suahair.com.au"
          target="_blank"
          rel="noopener noreferrer"
          style={linkStyle}
        >
          suahair.com.au
        </a>
      </p>
    </footer>
  );
};

export default SiteFooter;
