import React from "react";
import { Link } from "react-router-dom";

/** The app's own pages (its onboarding wizard), when it has them. */
export function openUrl(pkg) {
  const w = pkg.manifest && pkg.manifest.ui && pkg.manifest.ui.OnboardingWizard;
  return w && w.external && w.url ? w.url : null;
}

/** Opens an app: its own pages in a new tab when it has them, else its page in the Admin. */
export default function AppLink({ pkg, children, ...props }) {
  const external = openUrl(pkg);
  return external ? (
    <a href={external} target="_blank" rel="noopener noreferrer" {...props}>{children}</a>
  ) : (
    <Link to={`/packages/${pkg.name}`} {...props}>{children}</Link>
  );
}
